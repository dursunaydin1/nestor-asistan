// Sync engine (tech-architecture §10.3): push the outbox in order, then pull deltas per table.
// Last write wins; the server owns version/updated_at and de-duplicates retries by op id.
import type { PostgrestError } from '@supabase/supabase-js';
import { clearOfficeData, db, getMeta, setMeta, syncedTables, type SyncedTable } from './db.ts';
import {
  classifyError,
  isRetryable,
  mergeAfterPush,
  nextCursor,
  pullPageSize,
  pullSince,
  requestTimeoutMs,
  shouldApplyRemote,
  type Row,
} from './rules.ts';
import { supabase } from './supabase.ts';
import { onSyncRequested } from './syncTrigger.ts';

export type Profile = {
  id: string;
  org_id: string;
  name: string;
  role: 'admin' | 'staff';
  is_active: boolean;
  permission_version: number;
};
export type Office = { id: string; name: string; plan_id: string; status: string };

export type SyncReport = {
  at: string;
  outcome: 'ok' | 'offline' | 'signed_out' | 'no_office' | 'error';
  pushed: number;
  pulled: number;
  error?: string;
};

class RetryLater extends Error {}

const timeout = () => AbortSignal.timeout(requestTimeoutMs);

function failOrRetry(error: PostgrestError): never {
  if (isRetryable(error.code, navigator.onLine)) throw new RetryLater(error.message);
  throw new Error(error.message);
}

// Who am I, and did my permissions move? A role change or handover bumps permission_version;
// the local copy may then hold rows the user can no longer see, so it is pulled again from zero.
async function refreshProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, org_id, name, role, is_active, permission_version')
    .eq('id', userId)
    .abortSignal(timeout())
    .maybeSingle();
  if (error) failOrRetry(error);
  const profile = data as Profile | null;
  const known = await getMeta<Profile>('profile');
  if (!profile || !profile.is_active) {
    if (known) await clearOfficeData();
    await setMeta('profile', null);
    return null;
  }
  if (
    known &&
    (known.permission_version !== profile.permission_version || known.org_id !== profile.org_id)
  ) {
    await clearOfficeData();
  }
  await setMeta('profile', profile);

  const office = await supabase
    .from('organizations')
    .select('id, name, plan_id, status')
    .eq('id', profile.org_id)
    .abortSignal(timeout())
    .maybeSingle();
  if (office.error) failOrRetry(office.error);
  await setMeta('office', office.data);
  return profile;
}

async function push(): Promise<number> {
  // A previous run may have stopped mid-request (tab closed); those entries go back in the queue
  await db.outbox.where('status').equals('sending').modify({ status: 'pending' });
  const entries = await db.outbox.where('status').equals('pending').sortBy('seq');
  let pushed = 0;

  for (const entry of entries) {
    const seq = entry.seq;
    if (seq === undefined) continue;
    // An earlier write of the same row was rejected: later edits wait behind it
    const blocked = await db.outbox
      .where('[table+rowId]')
      .equals([entry.table, entry.rowId])
      .filter((other) => other.status === 'attention' && (other.seq ?? 0) < seq)
      .count();
    if (blocked > 0) continue;

    await db.outbox.update(seq, { status: 'sending' });
    const query =
      entry.op === 'insert'
        ? supabase.from(entry.table).insert(entry.values).select()
        : supabase.from(entry.table).update(entry.values).eq('id', entry.rowId).select();
    const { data, error } = await query.setHeader('x-op-id', entry.opId).abortSignal(timeout());

    if (error) {
      if (isRetryable(error.code, navigator.onLine)) {
        await db.outbox.update(seq, { status: 'pending' });
        throw new RetryLater(error.message);
      }
      await db.outbox.update(seq, {
        status: 'attention',
        problem: classifyError(error.code, error.message),
        error: `${error.code}: ${error.message}`,
      });
      continue;
    }

    const server = (data as Row[] | null)?.[0];
    await db.transaction('rw', db.table(entry.table), db.outbox, async () => {
      await db.outbox.delete(seq);
      // An empty answer means a retry the server had already applied: the pull brings the row
      if (!server) return;
      const newer = await db.outbox
        .where('[table+rowId]')
        .equals([entry.table, entry.rowId])
        .filter((next) => next.status === 'pending')
        .last();
      await db.table(entry.table).put(mergeAfterPush(server, newer?.values));
    });
    pushed++;
  }
  return pushed;
}

async function pullTable(name: SyncedTable): Promise<number> {
  const cursorKey = `cursor:${name}`;
  let cursor = await getMeta<string>(cursorKey);
  const since = pullSince(cursor, Date.now());
  // Keyset position after the first page: rows written in one transaction share updated_at
  let after: { updatedAt: string; id: string } | null = null;
  let total = 0;

  // A cursor too old to trust: drop everything the server can resend, keep unsent edits
  if (cursor && since === null) {
    const waiting = new Set(
      (await db.outbox.where('table').equals(name).toArray()).map((entry) => entry.rowId),
    );
    await db
      .table<Row, string>(name)
      .filter((row) => !waiting.has(row.id))
      .delete();
    cursor = undefined;
  }

  for (;;) {
    let query = supabase.from(name).select('*').order('updated_at').order('id').limit(pullPageSize);
    if (after) {
      const at = `"${after.updatedAt}"`;
      query = query.or(`updated_at.gt.${at},and(updated_at.eq.${at},id.gt.${after.id})`);
    } else if (since) {
      query = query.gt('updated_at', since);
    }
    const { data, error } = await query.abortSignal(timeout());
    if (error) failOrRetry(error);
    const rows = (data ?? []) as Row[];

    await db.transaction('rw', db.table(name), db.outbox, db.meta, async () => {
      // Read after the response: edits made while the request was in flight must survive
      const waiting = new Set(
        (await db.outbox.where('table').equals(name).toArray()).map((entry) => entry.rowId),
      );
      const table = db.table<Row, string>(name);
      for (const row of rows) {
        const local = await table.get(row.id);
        if (shouldApplyRemote(local, row, waiting.has(row.id))) await table.put(row);
      }
      cursor = nextCursor(cursor, rows);
      if (cursor) await setMeta(cursorKey, cursor);
    });

    total += rows.length;
    if (rows.length < pullPageSize) return total;
    // Next page strictly after the last row read (the overlap only applies to the first page)
    const last = rows[rows.length - 1];
    if (!last?.updated_at) return total;
    after = { updatedAt: last.updated_at, id: last.id };
  }
}

async function pullMembers(): Promise<void> {
  const { data, error } = await supabase.rpc('list_org_members').abortSignal(timeout());
  if (error) failOrRetry(error);
  await db.transaction('rw', db.members, async () => {
    await db.members.clear();
    await db.members.bulkPut(data ?? []);
  });
}

// Provinces and districts once (about a thousand rows); neighbourhoods per district on demand
async function pullRegions(): Promise<void> {
  if (await getMeta<boolean>('regions:base')) return;
  const [provinces, districts] = await Promise.all([
    supabase.from('provinces').select('id, name, name_normalized').abortSignal(timeout()),
    supabase
      .from('districts')
      .select('id, province_id, name, name_normalized')
      .limit(5000)
      .abortSignal(timeout()),
  ]);
  if (provinces.error) failOrRetry(provinces.error);
  if (districts.error) failOrRetry(districts.error);
  await db.provinces.bulkPut(provinces.data ?? []);
  await db.districts.bulkPut(districts.data ?? []);
  if ((provinces.data ?? []).length > 0) await setMeta('regions:base', true);
}

export async function ensureNeighborhoods(districtId: number): Promise<void> {
  if ((await db.neighborhoods.where('district_id').equals(districtId).count()) > 0) return;
  const { data, error } = await supabase
    .from('neighborhoods')
    .select('id, district_id, name, name_normalized')
    .eq('district_id', districtId)
    .abortSignal(timeout());
  if (!error) await db.neighborhoods.bulkPut(data ?? []);
}

let running: Promise<SyncReport> | null = null;

// Single flight: triggers (online, foreground, timer, writes, button) share one run
export function syncNow(): Promise<SyncReport> {
  running ??= (async (): Promise<SyncReport> => {
    const at = new Date().toISOString();
    const report = (outcome: SyncReport['outcome'], pushed = 0, pulled = 0, error?: string) => ({
      at,
      outcome,
      pushed,
      pulled,
      ...(error ? { error } : {}),
    });
    let result: SyncReport;
    try {
      if (!navigator.onLine) {
        result = report('offline');
      } else {
        const { data } = await supabase.auth.getSession();
        const user = data.session?.user;
        if (!user) {
          result = report('signed_out');
        } else if (!(await refreshProfile(user.id))) {
          result = report('no_office');
        } else {
          const pushed = await push();
          let pulled = 0;
          for (const name of syncedTables) pulled += await pullTable(name);
          await pullMembers();
          await pullRegions();
          result = report('ok', pushed, pulled);
        }
      }
    } catch (error) {
      if (error instanceof RetryLater) result = report('offline');
      else result = report('error', 0, 0, error instanceof Error ? error.message : String(error));
    }
    await setMeta('lastSync', result);
    return result;
  })().finally(() => {
    running = null;
  });
  return running;
}

// Online, back in the foreground, every minute, and shortly after every local write
export function startSync(): () => void {
  const run = () => void syncNow();
  const onVisible = () => document.visibilityState === 'visible' && run();
  window.addEventListener('online', run);
  document.addEventListener('visibilitychange', onVisible);
  const interval = setInterval(run, 60_000);
  onSyncRequested(run);
  run();
  return () => {
    window.removeEventListener('online', run);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(interval);
    onSyncRequested(null);
  };
}
