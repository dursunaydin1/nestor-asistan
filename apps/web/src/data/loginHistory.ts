// FR-AUTH: each real sign-in is written to login_history once (not every app start), so the user
// and the office admin can see which devices signed in. Best effort: a failure retries next start.
import { supabase } from './supabase.ts';

const deviceKey = 'nestor.deviceId';
const loggedKey = 'nestor.loginLogged';

function deviceId(): string {
  let id = localStorage.getItem(deviceKey);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(deviceKey, id);
  }
  return id;
}

export async function recordLogin(): Promise<void> {
  if (!navigator.onLine) return;
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user?.last_sign_in_at) return;
  // last_sign_in_at only moves on a real sign-in, not on a token refresh
  const marker = `${user.id}/${user.last_sign_in_at}`;
  if (localStorage.getItem(loggedKey) === marker) return;
  const { error } = await supabase.from('login_history').insert({
    user_agent: navigator.userAgent.slice(0, 500),
    device_id: deviceId(),
  });
  if (!error) localStorage.setItem(loggedKey, marker);
}
