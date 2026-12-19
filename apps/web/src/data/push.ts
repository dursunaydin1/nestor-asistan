// FR-NOTIF-02: Web Push on this device. The browser makes the subscription; the server stores
// it (push_subscriptions, own rows only) and deliver-push sends to it. The public VAPID key is
// public by design and comes from the build (VITE_VAPID_PUBLIC_KEY).
import { supabase } from './supabase.ts';

export type PushState = 'unsupported' | 'unconfigured' | 'denied' | 'off' | 'on';

const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replaceAll('-', '+').replaceAll('_', '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function encode(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  let binary = '';
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function supported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return (await navigator.serviceWorker.getRegistration()) ?? undefined;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (!vapidKey) return 'unconfigured';
  if (Notification.permission === 'denied') return 'denied';
  const subscription = await (await registration())?.pushManager.getSubscription();
  return subscription ? 'on' : 'off';
}

// Asks for permission, subscribes and stores the subscription for the signed-in user
export async function enablePush(device: string): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (!vapidKey) return 'unconfigured';
  if ((await Notification.requestPermission()) !== 'granted') {
    return Notification.permission === 'denied' ? 'denied' : 'off';
  }
  const reg = (await registration()) ?? (await navigator.serviceWorker.ready);
  const subscription =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(vapidKey),
    }));
  // Re-enabling on the same device replaces the earlier row instead of failing on the endpoint
  await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
  const { error } = await supabase.from('push_subscriptions').insert({
    endpoint: subscription.endpoint,
    p256dh: encode(subscription.getKey('p256dh')),
    auth_secret: encode(subscription.getKey('auth')),
    device: device.slice(0, 200),
  });
  if (error) {
    // Kept on the browser but unknown to the server would look "on" and never ring
    await subscription.unsubscribe();
    throw error;
  }
  return 'on';
}

// Removes the server row first, so a failure leaves nothing that could still be sent to
export async function disablePush(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (subscription) {
    const { error } = await supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', subscription.endpoint);
    if (error) throw error;
    await subscription.unsubscribe();
  }
  return 'off';
}

// On sign-out this device must stop receiving the user's notifications, whatever the server
// says: the row is removed while still signed in, and the browser subscription goes either way
// (a dead subscription is reported gone by the push service, so the server drops the row then).
export async function forgetPushOnThisDevice(): Promise<void> {
  if (!supported()) return;
  try {
    const subscription = await (await registration())?.pushManager.getSubscription();
    if (!subscription) return;
    try {
      // Reports failures in its result rather than throwing; either way the browser side goes
      await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
    } finally {
      await subscription.unsubscribe();
    }
  } catch {
    // Best effort: sign-out goes on
  }
}
