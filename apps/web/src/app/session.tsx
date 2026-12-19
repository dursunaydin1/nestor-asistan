// Who is signed in, and do they belong to an office? Works offline: the Supabase session lives in
// localStorage and the profile in IndexedDB, so a known user opens the app without a network.
import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { clearAll, db, getMeta } from '../data/db.ts';
import { recordLogin } from '../data/loginHistory.ts';
import { forgetPushOnThisDevice } from '../data/push.ts';
import { supabase, supabaseConfigured } from '../data/supabase.ts';
import {
  startSync,
  stopSync,
  syncNow,
  type Office,
  type Profile,
  type SyncReport,
} from '../data/sync.ts';

export type SessionState =
  | { status: 'loading' }
  | { status: 'unconfigured' }
  | { status: 'signed_out' }
  // Signed in but not in an office yet (or offline before the first sync)
  | { status: 'onboarding'; email: string; offline: boolean }
  | { status: 'ready'; email: string; profile: Profile; office: Office | null };

const SessionContext = createContext<SessionState>({ status: 'loading' });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<{ id: string; email: string } | null | undefined>(undefined);
  const [firstSync, setFirstSync] = useState<SyncReport | null>(null);
  const profile = useLiveQuery(() => getMeta<Profile | null>('profile'), [], undefined);
  const office = useLiveQuery(() => getMeta<Office | null>('office'), [], undefined);
  // Every run records its outcome; the latest one decides whether onboarding waits for a network
  const lastSync = useLiveQuery(() => getMeta<SyncReport>('lastSync'), [], undefined);
  const metaLoaded = useLiveQuery(async () => (await db.meta.count()) >= 0, [], false);

  useEffect(() => {
    if (!supabaseConfigured) return;
    void supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      setAuth(user ? { id: user.id, email: user.email ?? '' } : null);
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        // Stop the old session's sync first, so a late response cannot refill the cleared store
        stopSync();
        void clearAll();
      }
      const user = session?.user;
      setAuth(user ? { id: user.id, email: user.email ?? '' } : null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = auth?.id;
  useEffect(() => {
    if (!userId) return;
    setFirstSync(null);
    // The first run tells a new user apart from one who is merely offline
    void syncNow().then(setFirstSync);
    return startSync();
  }, [userId]);

  // A profile cached for someone else (an earlier user of this device) never counts
  const ownProfile = profile && profile.id === auth?.id ? profile : null;

  // Logged once the user belongs to an office (the row needs their office)
  const ownProfileId = ownProfile?.id;
  useEffect(() => {
    if (ownProfileId) void recordLogin().catch(() => undefined);
  }, [ownProfileId]);

  let state: SessionState;
  if (!supabaseConfigured) state = { status: 'unconfigured' };
  else if (auth === undefined || !metaLoaded) state = { status: 'loading' };
  else if (auth === null) state = { status: 'signed_out' };
  else if (ownProfile)
    state = { status: 'ready', email: auth.email, profile: ownProfile, office: office ?? null };
  else if (!firstSync) state = { status: 'loading' };
  else
    state = {
      status: 'onboarding',
      email: auth.email,
      offline: (lastSync ?? firstSync).outcome === 'offline',
    };

  return <SessionContext.Provider value={state}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  return useContext(SessionContext);
}

// Screens inside the app shell only render once the session is ready
export function useMe(): { profile: Profile; office: Office | null; email: string } {
  const session = useSession();
  if (session.status !== 'ready') throw new Error('useMe outside a ready session');
  return session;
}

// Clears this device only once the server has ended the session: a failed sign-out keeps both
// the session and the local data, and the error goes to the caller
export async function signOut(): Promise<void> {
  stopSync();
  // While still signed in: only the owner may delete the device's subscription
  await forgetPushOnThisDevice();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  await clearAll();
}
