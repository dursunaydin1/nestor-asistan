// Local store (IndexedDB via Dexie): a copy of what the user may see, the outbox of unsent writes
// and sync bookkeeping. Rows keep the server's column names, so a pulled row is stored as is.
import type {
  ContactLogValues,
  PersonValues,
  PropertyOwnerValues,
  PropertyPrivateValues,
  PropertyValues,
  ReminderValues,
  RequestValues,
} from '@app/shared';
import Dexie, { type EntityTable } from 'dexie';

type Synced = {
  id: string;
  org_id?: string;
  // 0 until the server has accepted the row
  version: number;
  created_at?: string;
  created_by?: string | null;
  updated_at?: string;
  deleted_at?: string | null;
};

export type Person = Synced &
  PersonValues & { owner_id: string; search_text?: string; anonymized_at?: string | null };
export type ContactLog = Synced & ContactLogValues & { owner_id?: string; contacted_at: string };
export type Reminder = Synced &
  ReminderValues & { user_id: string; person_id: string | null; property_id: string | null };
export type Property = Synced &
  PropertyValues & {
    agent_id: string;
    // Office-wide number; null until the server has assigned it
    code: number | null;
    completeness?: number;
    last_checked_at?: string;
    search_text?: string;
  };
export type PropertyPrivate = Synced & PropertyPrivateValues;
export type PropertyOwner = Synced & PropertyOwnerValues;
export type Request = Synced & RequestValues & { owner_id: string };
export type RequestRegion = Synced & {
  request_id: string;
  owner_id?: string;
  province_id: number | null;
  district_id: number | null;
  neighborhood_id: number | null;
};
export type RequestInterest = Synced & {
  person_id: string;
  request_id: string | null;
  property_id: string;
  source: string;
};
export type Match = Synced & {
  request_id: string;
  property_id: string;
  owner_id: string;
  score: number;
  tags: string[];
  score_detail: Record<string, unknown>;
  status: string;
  invalid_at: string | null;
};
// A filled document (see documents.ts); content is the snapshot that is printed and signed
export type DocumentKind = 'viewing' | 'authorization';
export type Doc = Synced & {
  owner_id?: string;
  kind: DocumentKind;
  person_id: string;
  property_ids: string[];
  content: Record<string, unknown>;
  signature: string | null;
  signed_at: string | null;
};
export type Member = { id: string; name: string; role: 'admin' | 'staff'; is_active: boolean };
export type Province = { id: number; name: string; name_normalized: string };
export type District = Province & { province_id: number };
export type Neighborhood = Province & { district_id: number };

export const syncedTables = [
  'persons',
  'contact_log',
  'reminders',
  'properties',
  'property_private',
  'property_owners',
  'requests',
  'request_regions',
  'request_interests',
  'matches',
  'documents',
] as const;
export type SyncedTable = (typeof syncedTables)[number];

// pending: waiting · sending: in flight · attention: rejected by the server, needs the user
export type OutboxStatus = 'pending' | 'sending' | 'attention';

export type OutboxEntry = {
  seq?: number;
  table: SyncedTable;
  rowId: string;
  op: 'insert' | 'update';
  values: Record<string, unknown>;
  // Sent as x-op-id so a retry whose first attempt landed is skipped by the server (ADR-0001)
  opId: string;
  status: OutboxStatus;
  // Sent at least once: its payload and op id are frozen, later edits get an entry of their own
  attempted?: boolean;
  problem?: string;
  error?: string;
  queuedAt: string;
};

export type Meta = { key: string; value: unknown };

class NestorDb extends Dexie {
  persons!: EntityTable<Person, 'id'>;
  contact_log!: EntityTable<ContactLog, 'id'>;
  reminders!: EntityTable<Reminder, 'id'>;
  properties!: EntityTable<Property, 'id'>;
  property_private!: EntityTable<PropertyPrivate, 'id'>;
  property_owners!: EntityTable<PropertyOwner, 'id'>;
  requests!: EntityTable<Request, 'id'>;
  request_regions!: EntityTable<RequestRegion, 'id'>;
  request_interests!: EntityTable<RequestInterest, 'id'>;
  matches!: EntityTable<Match, 'id'>;
  documents!: EntityTable<Doc, 'id'>;
  members!: EntityTable<Member, 'id'>;
  provinces!: EntityTable<Province, 'id'>;
  districts!: EntityTable<District, 'id'>;
  neighborhoods!: EntityTable<Neighborhood, 'id'>;
  outbox!: EntityTable<OutboxEntry, 'seq'>;
  meta!: EntityTable<Meta, 'key'>;

  constructor() {
    super('nestor');
    this.version(1).stores({
      persons: 'id, owner_id, client_status, updated_at',
      contact_log: 'id, person_id, contacted_at',
      reminders: 'id, due_date, user_id, person_id, property_id',
      properties: 'id, agent_id, status, kind, district_id, updated_at',
      property_private: 'id',
      property_owners: 'id, property_id, person_id',
      requests: 'id, person_id, owner_id, status',
      request_regions: 'id, request_id',
      request_interests: 'id, person_id, property_id',
      matches: 'id, request_id, property_id, status',
      members: 'id',
      provinces: 'id',
      districts: 'id, province_id',
      neighborhoods: 'id, district_id',
      outbox: '++seq, table, [table+rowId], status',
      meta: 'key',
    });
    // Documents (yer gösterme, yetki sözleşmesi)
    this.version(2).stores({ documents: 'id, person_id, kind, updated_at' });
  }
}

export const db = new NestorDb();

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}

// Office data only; regions are shared reference data and survive a re-pull
export async function clearOfficeData(): Promise<void> {
  await db.transaction(
    'rw',
    [...syncedTables.map((name) => db[name]), db.members, db.meta],
    async () => {
      await Promise.all(syncedTables.map((name) => db[name].clear()));
      await db.members.clear();
      await db.meta.where('key').startsWith('cursor:').delete();
    },
  );
}

// Sign-out: nothing of the office may stay on a shared phone
export async function clearAll(): Promise<void> {
  await Promise.all(db.tables.map((table) => table.clear()));
}
