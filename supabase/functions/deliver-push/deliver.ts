// Sends due notifications to every device of their recipient. Pure apart from the injected
// fetch, like deliver-email: the database decides who gets what and when (claim_due_pushes).
import { notificationText, notificationsPath } from '../_shared/messages.ts';
import { sendPush, type PushSubscriptionKeys, type VapidKeys } from '../_shared/webpush.ts';

export type DuePush = {
  id: string;
  kind: string;
  office_name: string;
  property_title: string | null;
  devices: PushSubscriptionKeys[];
};

export type PushEnv = { supabaseUrl: string; serviceKey: string; vapid: VapidKeys };

export type PushResult = {
  claimed: number;
  sent: number;
  failed: number;
  released: number;
  unrecorded: number;
  gone: number;
};

// Same timing as deliver-email: the database waits 60 s; no new notification after 20 s
const requestMs = 10_000;
const budgetMs = 20_000;

type Fetch = typeof fetch;

// What the service worker shows (public/push-sw.js reads exactly these fields)
export function pushMessage(row: DuePush) {
  const { title, body } = notificationText(row.kind, row.property_title);
  return { title, body: `${body} · ${row.office_name}`, url: notificationsPath, tag: row.id };
}

async function rpc(env: PushEnv, fetchFn: Fetch, name: string, body: unknown) {
  const response = await fetchFn(`${env.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: env.serviceKey,
      Authorization: `Bearer ${env.serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(requestMs),
  });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response;
}

export async function deliverPushes(
  env: PushEnv,
  fetchFn: Fetch = fetch,
  now: () => number = Date.now,
): Promise<PushResult> {
  const started = now();
  const claimed = (await (
    await rpc(env, fetchFn, 'claim_due_pushes', { p_limit: 20 })
  ).json()) as DuePush[];
  const result: PushResult = {
    claimed: claimed.length,
    sent: 0,
    failed: 0,
    released: 0,
    unrecorded: 0,
    gone: 0,
  };

  const untouched: string[] = [];
  for (const row of claimed) {
    if (now() - started > budgetMs) {
      untouched.push(row.id);
      continue;
    }
    const message = pushMessage(row);
    // A user's devices in parallel; one device taking it is a delivery
    const outcomes = await Promise.all(
      row.devices.map((device) => sendPush(device, message, env.vapid, fetchFn, requestMs)),
    );
    const gone = row.devices.filter((_, i) => {
      const outcome = outcomes[i];
      return outcome && !outcome.ok && outcome.gone;
    });
    const used = row.devices.filter((_, i) => outcomes[i]?.ok);
    const delivered = used.length > 0;
    const errors = outcomes.flatMap((outcome) => (outcome.ok ? [] : [outcome.error]));
    const error = delivered ? null : (errors[0] ?? 'no devices');
    result.gone += gone.length;
    if (error) result.failed++;
    else result.sent++;
    try {
      await rpc(env, fetchFn, 'finish_push', {
        p_id: row.id,
        p_error: error,
        p_gone: gone.map((device) => device.endpoint),
        p_used: used.map((device) => device.endpoint),
      });
    } catch {
      result.unrecorded++;
    }
  }

  if (untouched.length > 0) {
    try {
      await rpc(env, fetchFn, 'release_pushes', { p_ids: untouched });
      result.released = untouched.length;
    } catch {
      result.unrecorded += untouched.length;
    }
  }
  return result;
}
