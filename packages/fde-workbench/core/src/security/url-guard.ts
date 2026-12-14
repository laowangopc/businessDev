/**
 * Validate outbound intranet URLs:
 * - Only http/https, no embedded credentials or hash.
 * - Without an explicit allowlist, permits RFC1918 private IPv4 and loopback (127.0.0.1 / localhost).
 * - With FDE_ALLOWED_ORIGINS (comma-separated origins) or explicit `allowedOrigins`, enforces exact origin match.
 */
export function assertSafeIntranetUrl(raw: string, allowedOrigins?: ReadonlySet<string>): URL {
  const u = new URL(raw)
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.hash) {
    throw new Error(`不允许的 URL 协议或格式: ${raw}`)
  }

  const envOrigins = process.env.FDE_ALLOWED_ORIGINS
    ? new Set(
        process.env.FDE_ALLOWED_ORIGINS.split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )
    : undefined
  const effectiveAllowlist = allowedOrigins ?? envOrigins

  if (effectiveAllowlist && effectiveAllowlist.size > 0) {
    if (!effectiveAllowlist.has(u.origin)) {
      throw new Error(`目标地址不在允许的内网白名单中: ${u.origin}`)
    }
    return u
  }

  const isLoopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1'
  const isPrivateIPv4 = /^(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(
    u.hostname,
  )
  if (!isLoopback && !isPrivateIPv4) {
    throw new Error(`目标地址非内网/本地地址且未在白名单中: ${u.origin}`)
  }
  return u
}
