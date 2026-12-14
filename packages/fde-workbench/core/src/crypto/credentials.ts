import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

interface StoredCredentialEntry {
  scheme: 'dpapi' | 'aes-256-gcm'
  payload: string
  iv?: string
  tag?: string
  masked: string
  updatedAt: string
}

interface CredentialVaultFile {
  version: 1
  entries: Record<string, StoredCredentialEntry>
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim()
  if (!trimmed) return '(未配置)'
  if (trimmed.length <= 8) return '(已配置)'
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`
}

export interface CredentialVaultOptions {
  vaultDir: string
  /** Force AES-256-GCM instead of Windows DPAPI (useful in tests or non-Windows). */
  preferAes?: boolean
}

export class EncryptedCredentialVault {
  private readonly vaultPath: string
  private readonly masterKeyPath: string
  private readonly preferAes: boolean

  constructor(options: CredentialVaultOptions) {
    this.vaultPath = join(options.vaultDir, 'credentials.enc.json')
    this.masterKeyPath = join(options.vaultDir, '.vault.key')
    this.preferAes = options.preferAes ?? process.platform !== 'win32'
    mkdirSync(options.vaultDir, { recursive: true })
  }

  store(secret: string, existingRef?: string): { ref: string; masked: string } {
    const ref = existingRef ?? `cred_${randomUUID().replace(/-/g, '')}`
    const masked = maskSecret(secret)
    const entry = this.encrypt(secret, masked)
    const vault = this.readVault()
    vault.entries[ref] = entry
    this.writeVault(vault)
    return { ref, masked }
  }

  resolve(ref: string | null | undefined): string | null {
    if (!ref) return null
    const vault = this.readVault()
    const entry = vault.entries[ref]
    if (!entry) return null
    return this.decrypt(entry)
  }

  getMasked(ref: string | null | undefined): string {
    if (!ref) return '(未配置)'
    const vault = this.readVault()
    return vault.entries[ref]?.masked ?? '(已失效)'
  }

  delete(ref: string): boolean {
    const vault = this.readVault()
    if (!(ref in vault.entries)) return false
    delete vault.entries[ref]
    this.writeVault(vault)
    return true
  }

  private runWinDpapi(inputBase64: string, decrypting: boolean): string {
    const exe = join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    )
    const method = decrypting ? 'Unprotect' : 'Protect'
    const script = [
      "$ErrorActionPreference='Stop'",
      'Add-Type -AssemblyName System.Security',
      '$b=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
      `$r=[Security.Cryptography.ProtectedData]::${method}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)`,
      '[Console]::Write([Convert]::ToBase64String($r))',
    ].join('; ')
    try {
      return execFileSync(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
        input: inputBase64,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 10_000,
        maxBuffer: 1024 * 1024,
      }).trim()
    } catch {
      throw new Error('Windows DPAPI 加解密失败，已拒绝降级')
    }
  }

  private encrypt(plaintext: string, masked: string): StoredCredentialEntry {
    const updatedAt = new Date().toISOString()
    if (!this.preferAes && process.platform === 'win32') {
      const b64Plain = Buffer.from(plaintext, 'utf8').toString('base64')
      const protectedB64 = this.runWinDpapi(b64Plain, false)
      return { scheme: 'dpapi', payload: protectedB64, masked, updatedAt }
    }
    const key = this.getOrCreateMasterKey()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return {
      scheme: 'aes-256-gcm',
      payload: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      masked,
      updatedAt,
    }
  }

  private decrypt(entry: StoredCredentialEntry): string {
    if (entry.scheme === 'dpapi') {
      const plainB64 = this.runWinDpapi(entry.payload, true)
      return Buffer.from(plainB64, 'base64').toString('utf8')
    }
    const key = this.getOrCreateMasterKey()
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(entry.iv ?? '', 'base64'),
    )
    decipher.setAuthTag(Buffer.from(entry.tag ?? '', 'base64'))
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(entry.payload, 'base64')),
      decipher.final(),
    ])
    return decrypted.toString('utf8')
  }

  private getOrCreateMasterKey(): Buffer {
    if (existsSync(this.masterKeyPath)) {
      return Buffer.from(readFileSync(this.masterKeyPath, 'utf8').trim(), 'hex')
    }
    const key = randomBytes(32)
    mkdirSync(dirname(this.masterKeyPath), { recursive: true })
    writeFileSync(this.masterKeyPath, key.toString('hex'), { encoding: 'utf8', mode: 0o600 })
    try {
      chmodSync(this.masterKeyPath, 0o600)
    } catch {
      // Windows chmod is best-effort
    }
    return key
  }

  private readVault(): CredentialVaultFile {
    if (!existsSync(this.vaultPath)) {
      return { version: 1, entries: {} }
    }
    try {
      const parsed = JSON.parse(readFileSync(this.vaultPath, 'utf8')) as CredentialVaultFile
      if (parsed && parsed.version === 1 && typeof parsed.entries === 'object') {
        return parsed
      }
    } catch {
      // Fall through to empty vault
    }
    return { version: 1, entries: {} }
  }

  private writeVault(vault: CredentialVaultFile): void {
    mkdirSync(dirname(this.vaultPath), { recursive: true })
    writeFileSync(this.vaultPath, JSON.stringify(vault, null, 2), { encoding: 'utf8', mode: 0o600 })
    try {
      chmodSync(this.vaultPath, 0o600)
    } catch {
      // Windows chmod is best-effort
    }
  }
}
