// Local-first writes: the row changes in IndexedDB at once (the screen updates, offline too) and
// the change waits in the outbox until sync sends it.
import { db, type OutboxEntry, type SyncedTable } from './db.ts';
import { changedValues, type Row } from './rules.ts';
import { requestSync } from './syncTrigger.ts';

type Writable = Record<string, unknown>;

function table(name: SyncedTable) {
  return db.table<Row, string>(name);
}

// New row: id from the client so it can be referenced before the server has seen it
export async function insertRow(
  name: SyncedTable,
  values: Writable,
  localOnly: Writable = {},
): Promise<string> {
  const id = (values.id as string | undefined) ?? crypto.randomUUID();
  const now = new Date().toISOString();
  await db.transaction('rw', table(name), db.outbox, async () => {
    await table(name).put({
      ...localOnly,
      ...values,
      id,
      version: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await db.outbox.add({
      table: name,
      rowId: id,
      op: 'insert',
      values: { ...values, id },
      opId: crypto.randomUUID(),
      status: 'pending',
      queuedAt: now,
    });
  });
  requestSync();
  return id;
}

// Edit: only changed columns are queued. A change to a row whose write has not left yet is
// folded into that entry, so the server sees one write. An entry that was sent once keeps its
// payload: the server may already have claimed its op id, and a folded edit would be skipped.
export async function updateRow(name: SyncedTable, id: string, values: Writable): Promise<void> {
  await db.transaction('rw', table(name), db.outbox, async () => {
    const current = await table(name).get(id);
    if (!current) throw new Error(`${name} ${id} not found locally`);
    const changed = changedValues(current, values);
    if (Object.keys(changed).length === 0) return;

    await table(name).put({ ...current, ...changed, updated_at: new Date().toISOString() });
    const waiting = await db.outbox
      .where('[table+rowId]')
      .equals([name, id])
      .filter((entry) => entry.status === 'pending' && !entry.attempted)
      .last();
    if (waiting?.seq !== undefined) {
      await db.outbox.update(waiting.seq, { values: { ...waiting.values, ...changed } });
    } else {
      const entry: OutboxEntry = {
        table: name,
        rowId: id,
        op: 'update',
        values: changed,
        opId: crypto.randomUUID(),
        status: 'pending',
        queuedAt: new Date().toISOString(),
      };
      await db.outbox.add(entry);
    }
  });
  requestSync();
}

// Soft delete (30-day trash, FR-ADM-05)
export function deleteRow(name: SyncedTable, id: string): Promise<void> {
  return updateRow(name, id, { deleted_at: new Date().toISOString() });
}

// A rejected write the user gives up on: drop it and let the next pull restore the server copy.
// A rejected insert never existed on the server, so the row and every later edit of it go too.
export async function discardWrite(seq: number): Promise<void> {
  const entry = await db.outbox.get(seq);
  if (!entry) return;
  await db.transaction('rw', db.outbox, table(entry.table), db.meta, async () => {
    const sameRow = db.outbox.where('[table+rowId]').equals([entry.table, entry.rowId]);
    const local = await table(entry.table).get(entry.rowId);
    if (entry.op === 'insert' && !local?.version) {
      await sameRow.delete();
      await table(entry.table).delete(entry.rowId);
      // The id may still exist on the server (another device created it): re-pull to restore it
      await db.meta.delete(`cursor:${entry.table}`);
      return;
    }
    await db.outbox.delete(seq);
    if ((await sameRow.count()) === 0) {
      // Never seen by the server: nothing to restore
      if (!local || !local.version) await table(entry.table).delete(entry.rowId);
      else await table(entry.table).update(entry.rowId, { version: -1 });
    }
    // Force a full re-pull of this table so the server copy comes back (a pull already running
    // sees the reset and leaves it in place, see sync.ts)
    await db.meta.delete(`cursor:${entry.table}`);
  });
  requestSync();
}
