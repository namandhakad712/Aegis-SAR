/**
 * Shared API hardening primitives — rate limiting, admin authorization,
 * body-size caps, and id validation for the REST surface.
 *
 * Threading model: every mutating endpoint calls `rateLimit()` first and
 * destructive endpoints (DELETE) additionally call `requireAdmin()`.
 */

import { Prisma } from '@prisma/client';

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 30;

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Best-effort client identity (proxy-aware). */
export function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return request.headers.get('x-real-ip') ?? 'local';
}

/**
 * Fixed-window per-IP rate limiter (per server instance; sufficient for the
 * single-node deployments this platform targets).
 * Returns a ready-to-return 429 Response, or null when the request may pass.
 */
export function rateLimit(request: Request, bucket: string): Response | null {
  const now = Date.now();

  // Opportunistic sweep so the bucket map cannot grow unboundedly.
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }

  const key = `${bucket}:${clientIp(request)}`;
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return null;
  }
  b.count += 1;
  if (b.count > MAX_REQUESTS) {
    const retry = Math.max(1, Math.ceil((b.resetAt - now) / 1000));
    return Response.json(
      { error: `Rate limit exceeded (${MAX_REQUESTS} req/min). Retry in ${retry}s.` },
      { status: 429, headers: { 'retry-after': String(retry) } }
    );
  }
  return null;
}

/**
 * When ADMIN_TOKEN is set, destructive endpoints require the matching
 * `x-admin-token` header. When unset (dev / single-operator mode) access is
 * open — documented in docs/API.md and README.
 * Returns a ready-to-return 401 Response, or null when authorized.
 */
export function requireAdmin(request: Request): Response | null {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected) return null;
  const provided = request.headers.get('x-admin-token') ?? '';
  if (provided.length > 0 && timingSafeEqual(provided, expected)) return null;
  return Response.json(
    { error: 'Admin token required: send the x-admin-token header (ADMIN_TOKEN on the server).' },
    { status: 401 }
  );
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Reject oversized JSON bodies early (before parsing). */
export function bodySizeOk(request: Request, maxBytes = 1_000_000): boolean {
  const len = Number(request.headers.get('content-length') ?? '0');
  return !Number.isFinite(len) || len <= maxBytes;
}

/** Cuid-shaped id guard for path params (also sanitizes Content-Disposition). */
export function isValidId(id: string): boolean {
  return /^[a-z0-9]{1,40}$/i.test(id);
}

/** Prisma unique-constraint violation -> friendly 409. */
export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/** Reject non-object / null JSON bodies with the standard 400 contract. */
export function isJsonObject(body: unknown): body is Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body);
}
