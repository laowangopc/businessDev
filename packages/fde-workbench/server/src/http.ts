import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  checkFdePermission,
  normalizeFdeRole,
  type FdePermission,
  type FdeUserRole,
  type FdeWorkbenchStore,
} from '@deepseek-ai/dsh-fde-workbench-core'

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(body)
}

export function extractIdempotencyKey(req: IncomingMessage, body?: unknown): string | null {
  const headerVal = req.headers['idempotency-key'] ?? req.headers['x-idempotency-key']
  const fromHeader = Array.isArray(headerVal) ? headerVal[0] : headerVal
  const fromBody =
    body && typeof body === 'object' && 'idempotencyKey' in body
      ? (body as { idempotencyKey?: unknown }).idempotencyKey
      : undefined
  const raw = typeof fromHeader === 'string' && fromHeader.trim() ? fromHeader : typeof fromBody === 'string' ? fromBody : ''
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 128) return null
  return trimmed
}

export function replayIdempotentIfExists(
  res: ServerResponse,
  store: FdeWorkbenchStore,
  scope: string,
  idempotencyKey: string | null,
): boolean {
  if (!idempotencyKey) return false
  const cached = store.getIdempotentResponse(scope, idempotencyKey)
  if (!cached) return false
  res.setHeader('x-idempotency-key', idempotencyKey)
  res.setHeader('x-idempotency-replayed', 'true')
  sendJson(res, cached.statusCode, cached.payload)
  return true
}

export function sendIdempotentJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  store: FdeWorkbenchStore,
  scope: string,
  idempotencyKey: string | null,
): void {
  if (idempotencyKey && status >= 200 && status < 300) {
    store.saveIdempotentResponse(scope, idempotencyKey, status, payload)
    res.setHeader('x-idempotency-key', idempotencyKey)
    res.setHeader('x-idempotency-replayed', 'false')
  }
  sendJson(res, status, payload)
}

export function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): void {
  sendJson(res, status, {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
    // Flat code field preserved for callers checking top-level code
    code,
  })
}

export async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {} as T
  return JSON.parse(raw) as T
}

export function resolveRequestRole(req: IncomingMessage): FdeUserRole {
  const header = req.headers['x-fde-role'] ?? req.headers['x-gateway-role']
  const raw = Array.isArray(header) ? header[0] : header
  return normalizeFdeRole(raw)
}

export function enforcePermission(
  req: IncomingMessage,
  res: ServerResponse,
  permission: FdePermission,
): boolean {
  const role = resolveRequestRole(req)
  const check = checkFdePermission(role, permission)
  if (!check.allowed) {
    sendError(res, 403, 'RBAC_FORBIDDEN', `${check.reasonZh}。${check.nextStepZh}`, {
      role: check.role,
      permission: check.permission,
      nextStep: check.nextStepZh,
    })
    return false
  }
  return true
}

export function rejectEmpIdSpoofing(body: unknown, res: ServerResponse): boolean {
  if (body && typeof body === 'object' && 'empId' in body && (body as Record<string, unknown>).empId !== undefined) {
    sendError(
      res,
      403,
      'GATEWAY_IDENTITY_SPOOF_BLOCKED',
      '禁止前端自填 empId 字段，身份上下文必须由 Gateway / Harness 侧注入。',
    )
    return true
  }
  return false
}

export function paginateItems<T>(
  allItems: readonly T[],
  url: URL,
): { items: T[]; total: number; page: number; pageSize: number } {
  const pageRaw = Number(url.searchParams.get('page') ?? '1')
  const sizeRaw = Number(url.searchParams.get('pageSize') ?? '50')
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1
  const pageSize =
    Number.isFinite(sizeRaw) && sizeRaw >= 1 && sizeRaw <= 200 ? Math.floor(sizeRaw) : 50
  const start = (page - 1) * pageSize
  return {
    items: allItems.slice(start, start + pageSize),
    total: allItems.length,
    page,
    pageSize,
  }
}

export function matchRoute(pathname: string, pattern: string): Record<string, string> | null {
  const pathParts = pathname.replace(/\/+$/, '').split('/').filter(Boolean)
  const patParts = pattern.replace(/\/+$/, '').split('/').filter(Boolean)
  if (pathParts.length !== patParts.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < patParts.length; i++) {
    const pat = patParts[i]!
    const seg = pathParts[i]!
    if (pat.startsWith(':')) {
      params[pat.slice(1)] = decodeURIComponent(seg)
    } else if (pat !== seg) {
      return null
    }
  }
  return params
}
