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
export type Office = {
  id: string;
  name: string;
  plan_id: string;
  status: string;
  // Printed on documents
  legal_name?: string | null;
  license_no?: string | null;
  contact?: { phone?: string; address?: string } | null;
};

export type SyncReport = {
  at: string;
  outcome: 'ok' | 'offline' | 'signed_out' | 'no_office' | 'error';
  pushed: number;
  pulled: number;
  error?: string;
};

class RetryLater extends Error {}
// The session this work started in has ended (sign-out): nothing more may be written locally
class Stale extends Error {}

// Bumped by stopSync(); every run captures it and checks it before each local write, so a
// response that arrives after sign-out cannot put the previous user's data back
let generation = 0;
function check(gen: number): void {
  if (gen !== generation) throw new Stale();
}

const timeout = () => AbortSignal.timeout(requestTimeoutMs);

function failOrRetry(error: PostgrestError): never {
  if (isRetryable(error.code, navigator.onLine)) throw new RetryLater(error.message);
  throw new Error(error.message);
}

// Who am I, and did my permissions move? A role change or handover bumps permission_version;
// the local copy may then hold rows the user can no longer see, so it is pulled again from zero.
async function refreshProfile(userId: string, gen: number): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, org_id, name, role, is_active, permission_version')
    .eq('id', userId)
    .abortSignal(timeout())
    .maybeSingle();
  if (error) failOrRetry(error);
  check(gen);
  const profile = data as Profile | null;
  const known = await getMeta<Profile>('profile');
  // Sign-out may have run during the read above: never write a stale profile after it
  check(gen);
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
  check(gen);
  await setMeta('profile', profile);

  const office = await supabase
    .from('organizations')
    .select('id, name, plan_id, status, legal_name, license_no, contact')
    .eq('id', profile.org_id)
    .abortSignal(timeout())
    .maybeSingle();
  if (office.error) failOrRetry(office.error);
  check(gen);
  await setMeta('office', office.data);
  return profile;
}

async function push(gen: number): Promise<number> {
  // A previous run may have stopped mid-request (tab closed); those entries go back in the queue
  check(gen);
  // An entry left in flight may already have reached the server: retry it as attempted
  await db.outbox.where('status').equals('sending').modify({ status: 'pending', attempted: true });
  const queued = (await db.outbox.where('status').equals('pending').primaryKeys())
    .filter((key): key is number => typeof key === 'number')
    .sort((a, b) => a - b);
  let pushed = 0;

  for (const seq of queued) {
    // Claim and read in one step: what is sent is exactly what is frozen (see write.ts)
    check(gen);
    const entry = await db.transaction('rw', db.outbox, async () => {
      const current = await db.outbox.get(seq);
      if (!current || current.status !== 'pending') return null;
      // An earlier write of the same row was rejected: later edits wait behind it
      const blocked = await db.outbox
        .where('[table+rowId]')
        .equals([current.table, current.rowId])
        .filter((other) => other.status === 'attention' && (other.seq ?? 0) < seq)
        .count();
      if (blocked > 0) return null;
      await db.outbox.update(seq, { status: 'sending', attempted: true });
      return current;
    });
    if (!entry) continue;
    const query =
      entry.op === 'insert'
        ? supabase.from(entry.table).insert(entry.values).select()
        : supabase.from(entry.table).update(entry.values).eq('id', entry.rowId).select();
    const { data, error } = await query.setHeader('x-op-id', entry.opId).abortSignal(timeout());
    check(gen);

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
    // No row back is an earlier success only if the server claimed this op id before; otherwise
    // it refused silently (row hidden by RLS, office read-only or suspended meanwhile). Keep a
    // refusal visible instead of dropping the edit.
    let appliedBefore = false;
    if (!server && entry.attempted) {
      const claimed = await supabase
        .rpc('op_applied', { p_op_id: entry.opId })
        .abortSignal(timeout());
      check(gen);
      if (claimed.error) {
        await db.outbox.update(seq, { status: 'pending' });
        throw new RetryLater(claimed.error.message);
      }
      appliedBefore = claimed.data === true;
    }
    if (!server && !appliedBefore) {
      await db.outbox.update(seq, {
        status: 'attention',
        problem: 'forbidden',
        error: 'no row was changed',
      });
      continue;
    }
    await db.transaction('rw', db.table(entry.table), db.outbox, async () => {
      check(gen);
      await db.outbox.delete(seq);
      // An empty answer means a retry the server had already applied: the pull brings the row
      if (!server) return;
      // Every later edit of this row still waiting stays on top of the server copy
      const later = await db.outbox
        .where('[table+rowId]')
        .equals([entry.table, entry.rowId])
        .filter((next) => (next.seq ?? 0) > seq)
        .sortBy('seq');
      const waiting = later.length
        ? Object.assign({}, ...later.map((next) => next.values))
        : undefined;
      await db.table(entry.table).put(mergeAfterPush(server, waiting));
    });
    pushed++;
  }
  return pushed;
}

// The server deletes an anonymised person's documents outright, so no change reaches the pull:
// drop the local copies and any of their queued writes here (FR-PER-06)
async function forgetAnonymizedDocuments(gen: number): Promise<void> {
  await db.transaction('rw', db.persons, db.documents, db.outbox, async () => {
    check(gen);
    const gone = new Set(
      (await db.persons.filter((person) => Boolean(person.anonymized_at)).toArray()).map(
        (person) => person.id,
      ),
    );
    if (gone.size === 0) return;
    const ids = (
      await db.documents
        .where('person_id')
        .anyOf([...gone])
        .toArray()
    ).map((doc) => doc.id);
    if (ids.length === 0) return;
    await db.documents.bulkDelete(ids);
    await db.outbox
      .where('table')
      .equals('documents')
      .filter((entry) => ids.includes(entry.rowId))
      .delete();
  });
}

async function pullTable(name: SyncedTable, gen: number): Promise<number> {
  const cursorKey = `cursor:${name}`;
  let cursor = await getMeta<string>(cursorKey);
  const since = pullSince(cursor, Date.now());
  // Keyset position after the first page: rows written in one transaction share updated_at
  let after: { updatedAt: string; id: string } | null = null;
  let total = 0;

  // A cursor too old to trust: drop everything the server can resend, keep unsent edits
  if (cursor && since === null) {
    check(gen);
    await db.meta.delete(cursorKey);
    const waiting = new Set(
      (await db.outbox.where('table').equals(name).toArray()).map((entry) => entry.rowId),
    );
    await db
      .table<Row, string>(name)
      .filter((row) => !waiting.has(row.id))
      .delete();
    cursor = undefined;
  }

  // The cursor this pull continues from; if it changes meanwhile (a discard reset it), this pull
  // stops without writing, so the reset survives and the next run re-pulls the table
  let expected = cursor;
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

    let superseded = false;
    await db.transaction('rw', db.table(name), db.outbox, db.meta, async () => {
      check(gen);
      if ((await getMeta<string>(cursorKey)) !== expected) {
        superseded = true;
        return;
      }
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
      expected = cursor;
    });
    if (superseded) return total;

    total += rows.length;
    if (rows.length < pullPageSize) return total;
    // Next page strictly after the last row read (the overlap only applies to the first page)
    const last = rows[rows.length - 1];
    if (!last?.updated_at) return total;
    after = { updatedAt: last.updated_at, id: last.id };
  }
}

async function pullMembers(gen: number): Promise<void> {
  const { data, error } = await supabase.rpc('list_org_members').abortSignal(timeout());
  if (error) failOrRetry(error);
  await db.transaction('rw', db.members, async () => {
    check(gen);
    await db.members.clear();
    await db.members.bulkPut(data ?? []);
  });
}

// Provinces and districts once per dataset (about a thousand rows); neighbourhoods per district on
// demand. A new dataset (supabase/migrations/*_regions_data.sql) bumps the key, so a device drops
// what it cached before, sample rows included, and pulls the real list again.
const regionsKey = 'regions:2025';
async function pullRegions(gen: number): Promise<void> {
  if (await getMeta<boolean>(regionsKey)) return;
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
  if ((provinces.data ?? []).length === 0) return;
  const regionTables = [db.provinces, db.districts, db.neighborhoods, db.meta];
  await db.transaction('rw', regionTables, async () => {
    check(gen);
    await Promise.all([db.provinces.clear(), db.districts.clear(), db.neighborhoods.clear()]);
    await db.provinces.bulkPut(provinces.data ?? []);
    await db.districts.bulkPut(districts.data ?? []);
    await db.meta.delete('regions:base');
    await setMeta(regionsKey, true);
  });
}

export async function ensureNeighborhoods(districtId: number): Promise<void> {
  const gen = generation;
  if ((await db.neighborhoods.where('district_id').equals(districtId).count()) > 0) return;
  const { data, error } = await supabase
    .from('neighborhoods')
    .select('id, district_id, name, name_normalized')
    .eq('district_id', districtId)
    .abortSignal(timeout());
  if (!error && gen === generation) await db.neighborhoods.bulkPut(data ?? []);
}

let running: Promise<SyncReport> | null = null;

// Single flight: triggers (online, foreground, timer, writes, button) share one run
export function syncNow(): Promise<SyncReport> {
  const gen = generation;
  const run = (running ??= (async (): Promise<SyncReport> => {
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
        } else if (!(await refreshProfile(user.id, gen))) {
          result = report('no_office');
        } else {
          const pushed = await push(gen);
          let pulled = 0;
          for (const name of syncedTables) pulled += await pullTable(name, gen);
          await forgetAnonymizedDocuments(gen);
          await pullMembers(gen);
          await pullRegions(gen);
          result = report('ok', pushed, pulled);
        }
      }
    } catch (error) {
      if (error instanceof Stale) return report('signed_out');
      if (error instanceof RetryLater) result = report('offline');
      else result = report('error', 0, 0, error instanceof Error ? error.message : String(error));
    }
    if (gen !== generation) return report('signed_out');
    await setMeta('lastSync', result);
    return result;
  })().finally(() => {
    // A run of an ended session must not clear the slot of a newer one
    if (running === run) running = null;
  }));
  return run;
}

/**
 * Ends the current session's sync work: runs still in flight stop writing locally, and the next
 * syncNow() starts afresh instead of joining them. Call before clearing local data on sign-out.
 */
export function stopSync(): void {
  generation++;
  running = null;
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
