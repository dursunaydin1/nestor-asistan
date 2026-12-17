// Pure sync rules (tech-architecture §10.3, ADR-0001), generalised from the M0 spike that was
// tested on a phone in airplane mode. Kept free of I/O so every rule has a unit test.

export type Row = {
  id: string;
  version?: number;
  updated_at?: string;
  deleted_at?: string | null;
  [column: string]: unknown;
};

// updated_at is set at transaction start but visible only after commit, so re-read a window
export const pullOverlapMs = 5 * 60 * 1000;
// Tombstones are purged after 30 days; a cursor older than this cannot trust deltas
export const staleCursorMs = 25 * 24 * 60 * 60 * 1000;
// A request that hangs (behind a VPN with no network) would block the single-flight sync forever
export const requestTimeoutMs = 15_000;
export const pullPageSize = 1000;

// No code means the request never got a response (offline, aborted, timed out); PGRST3xx are
// JWT errors a token refresh fixes; 5xx-style codes and rate limits are transient.
export function isRetryable(code: string | undefined, online: boolean): boolean {
  if (!online || !code) return true;
  return code.startsWith('PGRST3') || code === '57014' || code === '40001' || code === '429';
}

// Rows may arrive twice because of the overlap window. Keep the newer version, and never replace
// a row that still has a local write waiting (or rejected) in the outbox.
export function shouldApplyRemote(
  local: Row | undefined,
  remote: Row,
  hasLocalWrite: boolean,
): boolean {
  if (hasLocalWrite) return false;
  return !local || (remote.version ?? 0) >= (local.version ?? 0);
}

// null means "pull everything": first sync, or a cursor too old to trust
export function pullSince(cursor: string | undefined, now: number): string | null {
  if (!cursor) return null;
  const time = Date.parse(cursor);
  if (Number.isNaN(time) || now - time > staleCursorMs) return null;
  return new Date(time - pullOverlapMs).toISOString();
}

export function nextCursor(current: string | undefined, rows: Row[]): string | undefined {
  return rows.reduce<string | undefined>((max, row) => {
    if (!row.updated_at) return max;
    return !max || Date.parse(row.updated_at) > Date.parse(max) ? row.updated_at : max;
  }, current);
}

// Only the columns that actually changed are sent: update grants are narrower than insert
// grants (a request's person cannot be changed) and a smaller write loses less in a conflict.
export function changedValues(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, unknown> {
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(after)) {
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(value ?? null)) changed[key] = value;
  }
  return changed;
}

// The server's row is the truth for its own fields (code, version, search text); values the user
// changed again while the request was in flight stay on top until their own write lands.
export function mergeAfterPush(
  server: Row,
  pendingValues: Record<string, unknown> | undefined,
): Row {
  return pendingValues ? { ...server, ...pendingValues, id: server.id } : server;
}

// Server error codes the user can act on; everything else is shown as a generic failure
export type WriteProblem = 'plan_limit' | 'duplicate' | 'forbidden' | 'invalid' | 'unknown';

export function classifyError(code: string | undefined, message: string | undefined): WriteProblem {
  if (code === 'P0001' && message?.startsWith('plan_limit')) return 'plan_limit';
  if (code === '23505') return 'duplicate';
  if (code === '42501' || code === 'PGRST301') return 'forbidden';
  if (code?.startsWith('22') || code?.startsWith('23')) return 'invalid';
  return 'unknown';
}
