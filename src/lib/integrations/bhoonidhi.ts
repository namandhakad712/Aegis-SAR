/**
 * Bhoonidhi (ISRO NRSC open-data portal) API adapter.
 *
 * HONESTY CONTRACT — this adapter never fabricates results:
 *   - Reachability is probed with a hard 5s AbortSignal timeout.
 *   - From networks outside India the host is DNS-SERVFAIL (geo-fenced),
 *     verified via Google and Cloudflare DoH on 2026-12-23 (and reconfirmed
 *     against the platform resolver). Because slow-SERVFAIL resolvers make
 *     fetch hit the deadline before any DNS error surfaces, a timed-out
 *     probe re-checks DNS with a bounded resolver: DNS failure is reported
 *     as { reachable: false, reason: "DNS_SERVFAIL_GEO_RESTRICTED" }, a
 *     slow-but-resolvable network as TIMEOUT_5S.
 *   - The login/search paths follow the published Bhoonidhi REST conventions
 *     but are UNVERIFIED (no reachable environment to confirm them); the base
 *     path is configurable via BHOONIDHI_API_BASE and each result carries
 *     that caveat explicitly rather than inventing a response shape.
 *   - searchDatasets() only runs after a successful login; no credentials are
 *     ever logged or echoed (tokens stay in-memory within a single call).
 *
 * Environment: BHOONIDHI_API_BASE (optional), BHOONIDHI_USERNAME,
 * BHOONIDHI_PASSWORD (both read from env only, never from code).
 */

import { Resolver } from 'node:dns/promises';

const DEFAULT_API_BASE = 'https://bhoonidhi.nrsc.gov.in/bhoonidhi-api/api/3.0';
const PROBE_TIMEOUT_MS = 5_000;
const DNS_CHECK_TIMEOUT_MS = 3_000;

/** Current API base path (env-overridable; default documented as unverified). */
export function bhoonidhiApiBase(): string {
  const base = process.env.BHOONIDHI_API_BASE;
  return base && base.trim() !== '' ? base.trim() : DEFAULT_API_BASE;
}

export function bhoonidhiCredentialsConfigured(): boolean {
  return Boolean(process.env.BHOONIDHI_USERNAME && process.env.BHOONIDHI_PASSWORD);
}

export interface BhoonidhiProbe {
  reachable: boolean;
  /** Set only when unreachable: DNS_SERVFAIL_GEO_RESTRICTED | TIMEOUT_5S | ... */
  reason?: string;
  /** HTTP status when the server answered (any status proves reachability). */
  httpStatus?: number;
  latencyMs?: number;
  endpoint: string;
}

export interface BhoonidhiLoginResult {
  ok: boolean;
  /** NOT_CONFIGURED | UNREACHABLE | HTTP_<status> | NO_TOKEN_IN_RESPONSE | ... */
  reason?: string;
  /** Session token on success — consumed in-process, never logged. */
  token?: string;
}

export interface BhoonidhiDatasetSearch {
  reachable: boolean;
  reason?: string;
  /** Raw catalog entries straight from the API; absent when nothing parsed. */
  datasets?: unknown[];
}

export interface BhoonidhiStatus {
  endpoint: string;
  credentialsConfigured: boolean;
  probe: BhoonidhiProbe;
  login?: { attempted: boolean; ok: boolean; reason?: string };
  conclusion:
    | 'UNREACHABLE'
    | 'REACHABLE_CREDENTIALS_MISSING'
    | 'REACHABLE_LOGIN_FAILED'
    | 'REACHABLE_LOGIN_OK';
}

/**
 * Classify a fetch failure into an honest machine-readable reason.
 * DNS-class failures from outside India are the verified geo-fence signature.
 */
function classifyNetworkError(err: unknown): string {
  const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
  const joined = [
    (err as Error)?.name,
    (err as Error)?.message,
    cause?.code,
    cause?.message,
  ]
    .filter((s): s is string => typeof s === 'string' && s !== '')
    .join(' ');
  if (/ENOTFOUND|EAI_AGAIN|EAI_FAIL|SERVFAIL|getaddrinfo/i.test(joined)) {
    return 'DNS_SERVFAIL_GEO_RESTRICTED';
  }
  if (/timeout|abort/i.test(joined)) return `TIMEOUT_${PROBE_TIMEOUT_MS / 1000}S`;
  return `NETWORK_ERROR: ${joined.slice(0, 160)}`;
}

/**
 * A fetch timeout can be the surface symptom of the verified DNS geo-fence
 * (resolvers that SERVFAIL slowly make fetch hit the AbortSignal deadline
 * before any DNS error surfaces). On timeout, resolve the hostname directly
 * with a bounded resolver: DNS failure => geo-fence reason, healthy DNS =>
 * a genuinely slow connection (TIMEOUT reason).
 */
async function honestFailureReason(err: unknown, url: string): Promise<string> {
  const base = classifyNetworkError(err);
  if (!base.startsWith('TIMEOUT_')) return base;
  const resolver = new Resolver({ timeout: DNS_CHECK_TIMEOUT_MS, tries: 1 });
  try {
    await resolver.resolve4(new URL(url).hostname);
    return base;
  } catch {
    return 'DNS_SERVFAIL_GEO_RESTRICTED';
  } finally {
    resolver.cancel();
  }
}

/**
 * Probe live reachability of the Bhoonidhi API base with a hard 5s timeout.
 * Any HTTP response (even 4xx/5xx) proves the host is reachable.
 */
export async function probeBhoonidhi(): Promise<BhoonidhiProbe> {
  const endpoint = bhoonidhiApiBase();
  const started = Date.now();
  try {
    const res = await fetch(endpoint, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    return {
      reachable: true,
      httpStatus: res.status,
      latencyMs: Date.now() - started,
      endpoint,
    };
  } catch (err) {
    return { reachable: false, reason: await honestFailureReason(err, endpoint), endpoint };
  }
}

/**
 * Login by posting JSON {username, password} to `<base>/login` (path
 * unverified — see module header). Returns the session token on success;
 * the token is never logged and credentials are never included in results.
 */
export async function bhoonidhiLogin(): Promise<BhoonidhiLoginResult> {
  const username = process.env.BHOONIDHI_USERNAME;
  const password = process.env.BHOONIDHI_PASSWORD;
  if (!username || !password) return { ok: false, reason: 'NOT_CONFIGURED' };

  try {
    const res = await fetch(`${bhoonidhiApiBase()}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, reason: `HTTP_${res.status}` };

    const body: unknown = await res.json();
    // Token field name is unverified; accept the common Bhoonidhi variants.
    let token: string | undefined;
    if (typeof body === 'string' && body !== '') {
      token = body;
    } else if (typeof body === 'object' && body !== null) {
      for (const key of ['token', 'access_token', 'tokenId', 'apiKey']) {
        const value = (body as Record<string, unknown>)[key];
        if (typeof value === 'string' && value !== '') {
          token = value;
          break;
        }
      }
    }
    if (!token) return { ok: false, reason: 'NO_TOKEN_IN_RESPONSE' };
    return { ok: true, token };
  } catch (err) {
    return { ok: false, reason: await honestFailureReason(err, `${bhoonidhiApiBase()}/login`) };
  }
}

/**
 * Dataset search — ONLY runs after a successful login. Query shape follows
 * the published Bhoonidhi REST conventions and is unverified; an unexpected
 * response body is reported honestly instead of being normalized away.
 */
export async function searchBhoonidhiDatasets(
  query: { dataset?: string; bbox?: string; startDate?: string; endDate?: string } = {}
): Promise<BhoonidhiDatasetSearch> {
  const login = await bhoonidhiLogin();
  if (!login.ok) {
    return { reachable: false, reason: `LOGIN_FAILED: ${login.reason ?? 'UNKNOWN'}` };
  }

  try {
    const res = await fetch(`${bhoonidhiApiBase()}/search`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(login.token ? { authorization: `Bearer ${login.token}` } : {}),
      },
      body: JSON.stringify(query),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!res.ok) return { reachable: false, reason: `HTTP_${res.status}` };

    const body: unknown = await res.json();
    if (Array.isArray(body)) return { reachable: true, datasets: body };
    if (typeof body === 'object' && body !== null) {
      const content = (body as Record<string, unknown>)['content'];
      if (Array.isArray(content)) return { reachable: true, datasets: content };
    }
    // Real server, real response — but a shape we cannot honestly parse.
    return { reachable: false, reason: 'UNEXPECTED_RESPONSE_SHAPE (unverified API contract)' };
  } catch (err) {
    return { reachable: false, reason: await honestFailureReason(err, `${bhoonidhiApiBase()}/search`) };
  }
}

/**
 * Full honest status: probe + (when reachable and credentials exist) a login
 * attempt. Used by GET /api/discovery/status; never throws, never logs
 * credentials, never echoes tokens.
 */
export async function bhoonidhiStatus(): Promise<BhoonidhiStatus> {
  const probe = await probeBhoonidhi();
  const credentialsConfigured = bhoonidhiCredentialsConfigured();
  if (!probe.reachable) {
    return { endpoint: probe.endpoint, credentialsConfigured, probe, conclusion: 'UNREACHABLE' };
  }
  if (!credentialsConfigured) {
    return {
      endpoint: probe.endpoint,
      credentialsConfigured,
      probe,
      conclusion: 'REACHABLE_CREDENTIALS_MISSING',
    };
  }
  const login = await bhoonidhiLogin();
  return {
    endpoint: probe.endpoint,
    credentialsConfigured,
    probe,
    login: { attempted: true, ok: login.ok, reason: login.reason },
    conclusion: login.ok ? 'REACHABLE_LOGIN_OK' : 'REACHABLE_LOGIN_FAILED',
  };
}
