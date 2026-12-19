import { createECDH, randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { toBase64Url } from '../_shared/webpush.ts';
import { deliverPushes, pushMessage, type DuePush } from './deliver.ts';

function device(name: string) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint: `https://push.example.test/${name}`,
    p256dh: toBase64Url(new Uint8Array(ecdh.getPublicKey())),
    auth: toBase64Url(new Uint8Array(randomBytes(16))),
  };
}

const vapidEcdh = createECDH('prime256v1');
vapidEcdh.generateKeys();
const env = {
  supabaseUrl: 'http://db.test',
  serviceKey: 'service',
  vapid: {
    publicKey: toBase64Url(new Uint8Array(vapidEcdh.getPublicKey())),
    privateKey: toBase64Url(new Uint8Array(vapidEcdh.getPrivateKey())),
    subject: 'mailto:ops@example.test',
  },
};

const row: DuePush = {
  id: 'n1',
  kind: 'property_match',
  office_name: 'E2E Emlak',
  property_title: 'Moda’da 3+1',
  devices: [device('phone'), device('old-laptop')],
};

// Push services answer per endpoint; the RPCs are recorded
function fakeServer(answers: Record<string, number>, rows: DuePush[]) {
  const calls: Record<string, unknown[]> = {};
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const target = String(url);
    const rpc = /\/rpc\/(\w+)$/.exec(target)?.[1];
    if (rpc) {
      (calls[rpc] ??= []).push(JSON.parse(String(init?.body)));
      return rpc === 'claim_due_pushes' ? Response.json(rows) : new Response(null, { status: 204 });
    }
    return new Response(null, { status: answers[target] ?? 201 });
  });
  return { fetchFn: fetchFn as typeof fetch, calls };
}

describe('pushMessage', () => {
  it('carries the shared text, the office, a link and the notification as tag', () => {
    expect(pushMessage(row)).toEqual({
      title: 'Portföyünüz eşleşti',
      body: 'Moda’da 3+1 portföyünüz bir müşteri talebiyle eşleşti. · E2E Emlak',
      url: '/daha-fazla/bildirimler',
      tag: 'n1',
    });
  });
});

describe('deliverPushes', () => {
  it('counts a push as sent when one device takes it and drops expired devices', async () => {
    const { fetchFn, calls } = fakeServer({ 'https://push.example.test/old-laptop': 410 }, [row]);
    const result = await deliverPushes(env, fetchFn);
    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0, released: 0, unrecorded: 0, gone: 1 });
    expect(calls.finish_push).toEqual([
      {
        p_id: 'n1',
        p_error: null,
        p_gone: ['https://push.example.test/old-laptop'],
        p_used: ['https://push.example.test/phone'],
      },
    ]);
  });

  it('keeps the error for a retry when no device takes it', async () => {
    const { fetchFn, calls } = fakeServer(
      { 'https://push.example.test/phone': 503, 'https://push.example.test/old-laptop': 503 },
      [row],
    );
    expect(await deliverPushes(env, fetchFn)).toMatchObject({ sent: 0, failed: 1, gone: 0 });
    expect(calls.finish_push?.[0]).toMatchObject({ p_id: 'n1', p_gone: [], p_used: [] });
    expect((calls.finish_push?.[0] as { p_error: string }).p_error).toMatch(
      /^push service HTTP 503/,
    );
  });

  it('gives back what it has no time left for', async () => {
    const rows = [row, { ...row, id: 'n2' }];
    let clock = 0;
    const { fetchFn, calls } = fakeServer({}, rows);
    const slow = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (!String(url).includes('/rpc/')) clock += 25_000;
      return fetchFn(url, init);
    });
    const result = await deliverPushes(env, slow as typeof fetch, () => clock);
    expect(result).toMatchObject({ claimed: 2, sent: 1, released: 1 });
    expect(calls.release_pushes).toEqual([{ p_ids: ['n2'] }]);
  });
});

describe('notification text', () => {
  it('keeps the fallback in lower case inside a sentence', () => {
    expect(pushMessage({ ...row, kind: 'change_request', property_title: null }).body).toBe(
      'Bir ekip arkadaşınız bir portföy için düzeltme istedi. · E2E Emlak',
    );
  });
});
