// E2E helpers: a real local Supabase (supabase start), users created through the Auth admin API
// and their session handed to the browser, so tests do not depend on e-mail delivery.
import { test as base, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// Well-known keys of the local Supabase CLI stack (public, documented defaults)
export const supabaseUrl = process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:54321';
export const anonKey =
  process.env.E2E_SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const serviceKey =
  process.env.E2E_SUPABASE_SERVICE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

// supabase-js stores the session under sb-<first host label>-auth-token
const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

async function call(path: string, init: RequestInit & { key?: string; token?: string } = {}) {
  const response = await fetch(`${supabaseUrl}${path}`, {
    ...init,
    headers: {
      apikey: init.key ?? anonKey,
      Authorization: `Bearer ${init.token ?? init.key ?? anonKey}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${text}`);
  return text ? (JSON.parse(text) as unknown) : null;
}

export type TestUser = { email: string; session: Record<string, unknown>; token: string };

export async function createUser(): Promise<TestUser> {
  const email = `e2e-${randomUUID()}@example.test`;
  const password = randomUUID();
  await call('/auth/v1/admin/users', {
    method: 'POST',
    key: serviceKey,
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const session = (await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })) as Record<string, unknown>;
  return { email, session, token: session.access_token as string };
}

export async function rpc(
  user: TestUser,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  return call(`/rest/v1/rpc/${name}`, {
    method: 'POST',
    token: user.token,
    body: JSON.stringify(args),
  });
}

export async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (!sessionStorage.getItem('e2e-session-set')) {
        localStorage.setItem(key, value);
        sessionStorage.setItem('e2e-session-set', '1');
      }
    },
    [storageKey, JSON.stringify(user.session)] as const,
  );
}

// Inserts a row as the user, through the same REST API and RLS as the app
export async function insertAs(
  user: TestUser,
  table: string,
  row: Record<string, unknown>,
): Promise<void> {
  await call(`/rest/v1/${table}`, { method: 'POST', token: user.token, body: JSON.stringify(row) });
}

// A second member of the admin's office: the office moves to a plan with room for them, then
// the admin invites them and they accept
export async function addColleague(admin: TestUser, name: string): Promise<TestUser> {
  const adminId = (admin.session.user as { id: string }).id;
  const [profile] = (await call(`/rest/v1/profiles?id=eq.${adminId}&select=org_id`, {
    key: serviceKey,
  })) as { org_id: string }[];
  await call(`/rest/v1/organizations?id=eq.${profile?.org_id}`, {
    method: 'PATCH',
    key: serviceKey,
    body: JSON.stringify({ plan_id: 'standard' }),
  });
  const colleague = await createUser();
  const invitation = (await rpc(admin, 'create_invitation', { p_email: colleague.email })) as {
    token: string;
  };
  await rpc(colleague, 'accept_invitation', { p_token: invitation.token, p_user_name: name });
  return colleague;
}

// Reads rows as the user (REST query string after the table name), e.g. to wait for a sync
export async function selectAs(user: TestUser, query: string): Promise<unknown[]> {
  return (await call(`/rest/v1/${query}`, { token: user.token })) as unknown[];
}

// Makes the user a platform admin (there is no in-app way to become one)
export async function makePlatformAdmin(user: TestUser): Promise<void> {
  const userId = (user.session.user as { id: string }).id;
  await call('/rest/v1/platform_admins', {
    method: 'POST',
    key: serviceKey,
    body: JSON.stringify({ user_id: userId }),
  });
}

// Sample regions (scripts/import-regions/fixtures/sample.csv), loaded once per run
export async function seedRegions(): Promise<void> {
  const upsert = (table: string, rows: unknown[]) =>
    call(`/rest/v1/${table}`, {
      method: 'POST',
      key: serviceKey,
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify(rows),
    });
  await upsert('provinces', [{ id: 34, name: 'İSTANBUL', name_normalized: 'istanbul' }]);
  await upsert('districts', [
    { id: 1001, province_id: 34, name: 'KADIKÖY', name_normalized: 'kadıköy' },
    { id: 1002, province_id: 34, name: 'ÜSKÜDAR', name_normalized: 'üsküdar' },
  ]);
  await upsert('neighborhoods', [
    { id: 100101, district_id: 1001, name: 'Caferağa', name_normalized: 'caferağa' },
    { id: 100102, district_id: 1001, name: 'Moda', name_normalized: 'moda' },
    { id: 100201, district_id: 1002, name: 'Kuzguncuk', name_normalized: 'kuzguncuk' },
  ]);
}

// A signed-in admin of a fresh office, already on the Today screen
export const test = base.extend<{ user: TestUser }>({
  user: async ({ page }, use) => {
    const user = await createUser();
    await rpc(user, 'create_office', { p_office_name: 'E2E Emlak', p_user_name: 'Ayşe Danışman' });
    await signIn(page, user);
    await use(user);
  },
});

export { expect };
