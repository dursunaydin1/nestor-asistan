// Who is signed in, and do they belong to an office? Works offline: the Supabase session lives in
// localStorage and the profile in IndexedDB, so a known user opens the app without a network.
import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { clearAll, db, getMeta } from '../data/db.ts';
import { supabase, supabaseConfigured } from '../data/supabase.ts';
import { startSync, syncNow, type Office, type Profile, type SyncReport } from '../data/sync.ts';

export type SessionState =
  | { status: 'loading' }
  | { status: 'unconfigured' }
  | { status: 'signed_out' }
  // Signed in but not in an office yet (or offline before the first sync)
  | { status: 'onboarding'; email: string; offline: boolean }
  | { status: 'ready'; email: string; profile: Profile; office: Office | null };

const SessionContext = createContext<SessionState>({ status: 'loading' });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<{ email: string } | null | undefined>(undefined);
  const [firstSync, setFirstSync] = useState<SyncReport | null>(null);
  const profile = useLiveQuery(() => getMeta<Profile | null>('profile'), [], undefined);
  const office = useLiveQuery(() => getMeta<Office | null>('office'), [], undefined);
  const metaLoaded = useLiveQuery(async () => (await db.meta.count()) >= 0, [], false);

  useEffect(() => {
    if (!supabaseConfigured) return;
    void supabase.auth.getSession().then(({ data }) => {
      setAuth(data.session ? { email: data.session.user.email ?? '' } : null);
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') void clearAll();
      setAuth(session ? { email: session.user.email ?? '' } : null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signedIn = Boolean(auth);
  useEffect(() => {
    if (!signedIn) return;
    // The first run tells a new user apart from one who is merely offline
    void syncNow().then(setFirstSync);
    return startSync();
  }, [signedIn]);

  let state: SessionState;
  if (!supabaseConfigured) state = { status: 'unconfigured' };
  else if (auth === undefined || !metaLoaded) state = { status: 'loading' };
  else if (auth === null) state = { status: 'signed_out' };
  else if (profile) state = { status: 'ready', email: auth.email, profile, office: office ?? null };
  else if (!firstSync) state = { status: 'loading' };
  else
    state = { status: 'onboarding', email: auth.email, offline: firstSync.outcome === 'offline' };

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

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
  await clearAll();
}
