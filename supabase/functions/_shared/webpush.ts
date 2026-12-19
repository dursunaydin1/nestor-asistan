// Web Push without packages, on WebCrypto only (works in Deno and Node):
//   - VAPID (RFC 8292): an ES256 JWT for the push service's origin, sent with our public key
//   - Message encryption (RFC 8291, "aes128gcm" of RFC 8188): one record, nobody but the
//     browser that subscribed can read the payload
// Keys are base64url: the public key is the 65-byte uncompressed P-256 point, the private key
// the 32-byte scalar ("npx web-push generate-vapid-keys" prints exactly these).

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };
export type VapidKeys = { publicKey: string; privateKey: string; subject: string };

const encoder = new TextEncoder();

export function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, data));
}

// HKDF with a single output block (all lengths here are at most 32 bytes)
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

function assertPoint(bytes: Uint8Array, what: string) {
  if (bytes.length !== 65 || bytes[0] !== 4) throw new Error(`${what}: not a P-256 public key`);
}

export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const publicKey = fromBase64Url(keys.publicKey);
  assertPoint(publicKey, 'VAPID public key');
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x: toBase64Url(publicKey.slice(1, 33)),
    y: toBase64Url(publicKey.slice(33, 65)),
    d: keys.privateKey,
    ext: true,
  };
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const part = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    // Push services refuse tokens valid for more than 24 hours
    exp: nowSeconds + 12 * 60 * 60,
    sub: keys.subject,
  })}`;
  // WebCrypto returns r || s, which is the JWS form ES256 expects
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signingKey,
      encoder.encode(unsigned),
    ),
  );
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${keys.publicKey}`;
}

export async function encryptPayload(
  payload: Uint8Array,
  subscription: Pick<PushSubscriptionKeys, 'p256dh' | 'auth'>,
): Promise<Uint8Array> {
  const uaPublic = fromBase64Url(subscription.p256dh);
  assertPoint(uaPublic, 'subscription p256dh');
  const authSecret = fromBase64Url(subscription.auth);
  if (authSecret.length !== 16) throw new Error('subscription auth: must be 16 bytes');

  const local = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const remote = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: remote }, local.privateKey, 256),
  );

  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);

  // One record: the payload, then the 0x02 delimiter that marks the last record
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      concat(payload, new Uint8Array([2])),
    ),
  );

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concat(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

export type PushOutcome = { ok: true } | { ok: false; gone: boolean; error: string };

// gone: the subscription no longer exists (404/410) and should be deleted
export async function sendPush(
  subscription: PushSubscriptionKeys,
  message: unknown,
  keys: VapidKeys,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 10_000,
): Promise<PushOutcome> {
  let body: Uint8Array;
  try {
    body = await encryptPayload(encoder.encode(JSON.stringify(message)), subscription);
  } catch (cause) {
    // Keys the browser could never have produced: the subscription is unusable
    return {
      ok: false,
      gone: true,
      error: `bad subscription keys: ${String(cause).slice(0, 200)}`,
    };
  }
  try {
    const response = await fetchFn(subscription.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidAuthorization(subscription.endpoint, keys),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(24 * 60 * 60),
        Urgency: 'normal',
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) return { ok: true };
    const detail = (await response.text()).slice(0, 200);
    return {
      ok: false,
      gone: response.status === 404 || response.status === 410,
      error: `push service HTTP ${response.status}: ${detail}`,
    };
  } catch (cause) {
    return { ok: false, gone: false, error: `push failed: ${String(cause).slice(0, 200)}` };
  }
}
