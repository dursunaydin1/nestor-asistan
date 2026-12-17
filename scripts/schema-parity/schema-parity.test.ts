// Keeps packages/shared in step with the database (M1 step 11). It reads the migrations, so a new
// CHECK value or a renamed column fails here, in the unit tests, instead of in an agent's outbox.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  changeRequestStatuses,
  clientStatuses,
  contactChannels,
  contactLogSchema,
  interestSources,
  matchStatuses,
  mediaKinds,
  paymentMethods,
  personRoles,
  personSchema,
  propertyChangeRequestSchema,
  propertyKinds,
  propertyOwnerSchema,
  propertyPrivateSchema,
  propertySchema,
  propertyStatuses,
  reminderKinds,
  reminderSchema,
  requestInterestSchema,
  requestRegionSchema,
  requestSchema,
  requestStatuses,
  transactions,
  urgencies,
  userRoles,
} from '@app/shared';
import { describe, expect, it } from 'vitest';

const migrationsDir = join(import.meta.dirname, '../../supabase/migrations');
const sql = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => readFileSync(join(migrationsDir, name), 'utf8'))
  .join('\n')
  // Comments may quote values or column names that are not constraints
  .replace(/--[^\n]*/g, '');

function tableBody(table: string): string {
  const match = new RegExp(`create table public\\.${table} \\(([\\s\\S]*?)\\n\\);`).exec(sql);
  if (!match?.[1]) throw new Error(`table public.${table} not found in the migrations`);
  return match[1];
}

function quoted(list: string): string[] {
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1] as string);
}

// Values a column may hold: `col in ('a', 'b')` or `col <@ array['a', 'b']::text[]`
function allowedValues(table: string, column: string): string[] {
  const body = tableBody(table);
  const scalar = new RegExp(`check \\(${column} in \\(([^)]*)\\)\\)`).exec(body);
  if (scalar?.[1]) return quoted(scalar[1]);
  const array = new RegExp(`${column} <@ array\\[([^\\]]*)\\]`).exec(body);
  if (array?.[1]) return quoted(array[1]);
  throw new Error(`no value list for ${table}.${column}`);
}

// Columns a client may insert: the union of every `grant insert (…) on public.table`
function insertableColumns(table: string): Set<string> {
  const columns = new Set<string>();
  const pattern = new RegExp(
    `grant insert \\(([^)]*)\\)\\s+on public\\.${table} to authenticated`,
    'g',
  );
  for (const match of sql.matchAll(pattern)) {
    for (const column of (match[1] as string).split(',')) columns.add(column.trim());
  }
  if (columns.size === 0) throw new Error(`no insert grant for public.${table}`);
  return columns;
}

describe('value lists match the database CHECKs', () => {
  it.each([
    ['persons', 'roles', personRoles],
    ['persons', 'client_status', clientStatuses],
    ['contact_log', 'channel', contactChannels],
    ['reminders', 'kind', reminderKinds],
    ['properties', 'kind', propertyKinds],
    ['properties', 'transactions', transactions],
    ['properties', 'status', propertyStatuses],
    ['property_media', 'kind', mediaKinds],
    ['property_change_requests', 'status', changeRequestStatuses],
    ['requests', 'kind', propertyKinds],
    ['requests', 'transactions', transactions],
    ['requests', 'status', requestStatuses],
    ['requests', 'urgency', urgencies],
    ['requests', 'payment', paymentMethods],
    ['request_interests', 'source', interestSources],
    ['matches', 'status', matchStatuses],
    ['profiles', 'role', userRoles],
  ] as const)('%s.%s', (table, column, values) => {
    expect([...values].sort()).toEqual(allowedValues(table, column).sort());
  });
});

describe('write schemas only send columns the client may insert', () => {
  it.each([
    ['persons', personSchema],
    ['contact_log', contactLogSchema],
    ['reminders', reminderSchema],
    ['properties', propertySchema],
    ['property_private', propertyPrivateSchema],
    ['property_owners', propertyOwnerSchema],
    ['property_change_requests', propertyChangeRequestSchema],
    ['requests', requestSchema],
    ['request_regions', requestRegionSchema],
    ['request_interests', requestInterestSchema],
  ] as const)('%s', (table, schema) => {
    const allowed = insertableColumns(table);
    expect(Object.keys(schema.shape).filter((key) => !allowed.has(key))).toEqual([]);
  });
});

describe('the parser itself', () => {
  it('fails loudly on an unknown table or column', () => {
    expect(() => tableBody('no_such_table')).toThrow();
    expect(() => allowedValues('persons', 'name')).toThrow();
  });
});
