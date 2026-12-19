// Cross-checked with http_ece, an independent RFC 8188 implementation: what we encrypt must
// decrypt there with the browser's keys, and the VAPID token must verify with our public key.
import { createECDH, randomBytes } from 'node:crypto';
import { decrypt } from 'http_ece';
import { describe, expect, it, vi } from 'vitest';
import {
  encryptPayload,
  fromBase64Url,
  sendPush,
  toBase64Url,
  vapidAuthorization,
} from './webpush.ts';

function browserKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    subscription: {
      endpoint: 'https://push.example.test/send/abc',
      p256dh: toBase64Url(new Uint8Array(ecdh.getPublicKey())),
      auth: toBase64Url(new Uint8Array(auth)),
    },
  };
}

function vapidKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    publicKey: toBase64Url(new Uint8Array(ecdh.getPublicKey())),
    privateKey: toBase64Url(new Uint8Array(ecdh.getPrivateKey())),
    subject: 'mailto:ops@example.test',
  };
}

describe('encryptPayload', () => {
  it('produces an aes128gcm body the subscribing browser can decrypt', async () => {
    const { ecdh, auth, subscription } = browserKeys();
    const message = JSON.stringify({ title: 'Yeni eşleşme', body: 'Kadıköy’de 3+1' });
    const body = await encryptPayload(new TextEncoder().encode(message), subscription);

    const plain = decrypt(Buffer.from(body), {
      version: 'aes128gcm',
      privateKey: ecdh,
      authSecret: auth,
    });
    expect(plain.toString('utf8')).toBe(message);
    // Header: 16-byte salt, record size 4096, then our 65-byte ephemeral key
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    expect(body[20]).toBe(65);
  });

  it('refuses keys that are not a P-256 point or a 16-byte secret', async () => {
    const { subscription } = browserKeys();
    await expect(
      encryptPayload(new Uint8Array([1]), { ...subscription, p256dh: 'AAAA' }),
    ).rejects.toThrow('p256dh');
    await expect(
      encryptPayload(new Uint8Array([1]), { ...subscription, auth: 'AAAA' }),
    ).rejects.toThrow('auth');
  });
});

describe('vapidAuthorization', () => {
  it('signs a token for the push service origin that verifies with the public key', async () => {
    const keys = vapidKeys();
    const header = await vapidAuthorization(
      'https://fcm.googleapis.com/fcm/send/xyz',
      keys,
      1_000_000,
    );
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, head, claims, signature, k] = match as unknown as string[];
    expect(k).toBe(keys.publicKey);
    expect(JSON.parse(new TextDecoder().decode(fromBase64Url(claims)))).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: 1_000_000 + 12 * 60 * 60,
      sub: 'mailto:ops@example.test',
    });

    const publicKey = await crypto.subtle.importKey(
      'raw',
      fromBase64Url(keys.publicKey),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      fromBase64Url(signature),
      new TextEncoder().encode(`${head}.${claims}`),
    );
    expect(valid).toBe(true);
  });
});

describe('sendPush', () => {
  it('posts the encrypted message with the Web Push headers', async () => {
    const { subscription } = browserKeys();
    const fetchFn = vi.fn(async () => new Response(null, { status: 201 }));
    const outcome = await sendPush(subscription, { title: 'x' }, vapidKeys(), fetchFn);
    expect(outcome).toEqual({ ok: true });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(subscription.endpoint);
    expect(init.headers).toMatchObject({
      'Content-Encoding': 'aes128gcm',
      TTL: '86400',
    });
  });

  it('marks expired subscriptions as gone and keeps other failures for a retry', async () => {
    const { subscription } = browserKeys();
    const gone = await sendPush(
      subscription,
      {},
      vapidKeys(),
      async () => new Response('expired', { status: 410 }),
    );
    expect(gone).toMatchObject({ ok: false, gone: true });
    const busy = await sendPush(
      subscription,
      {},
      vapidKeys(),
      async () => new Response('busy', { status: 503 }),
    );
    expect(busy).toMatchObject({ ok: false, gone: false, error: 'push service HTTP 503: busy' });
    const broken = await sendPush({ ...subscription, p256dh: 'AAAA' }, {}, vapidKeys());
    expect(broken).toMatchObject({ ok: false, gone: true });
  });
});
