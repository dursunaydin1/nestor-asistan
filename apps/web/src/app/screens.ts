import type { ComponentType } from 'react';

type Loader = () => Promise<{ Component: ComponentType }>;

// Every signed-in screen, loaded on demand so the initial bundle stays within the PRD §12 budget
export const screens = {
  today: async () => ({ Component: (await import('../features/today/TodayPage.tsx')).TodayPage }),
  query: async () => ({ Component: (await import('../features/query/QueryPage.tsx')).QueryPage }),
  portfolio: async () => ({
    Component: (await import('../features/properties/PortfolioPage.tsx')).PortfolioPage,
  }),
  propertyForm: async () => ({
    Component: (await import('../features/properties/PropertyFormPage.tsx')).PropertyFormPage,
  }),
  propertyDetail: async () => ({
    Component: (await import('../features/properties/PropertyDetailPage.tsx')).PropertyDetailPage,
  }),
  customers: async () => ({
    Component: (await import('../features/persons/CustomersPage.tsx')).CustomersPage,
  }),
  personForm: async () => ({
    Component: (await import('../features/persons/PersonFormPage.tsx')).PersonFormPage,
  }),
  personDetail: async () => ({
    Component: (await import('../features/persons/PersonDetailPage.tsx')).PersonDetailPage,
  }),
  requestForm: async () => ({
    Component: (await import('../features/requests/RequestFormPage.tsx')).RequestFormPage,
  }),
  requestDetail: async () => ({
    Component: (await import('../features/requests/RequestDetailPage.tsx')).RequestDetailPage,
  }),
  contactNote: async () => ({
    Component: (await import('../features/persons/ContactNotePage.tsx')).ContactNotePage,
  }),
  documentForm: async () => ({
    Component: (await import('../features/documents/DocumentFormPage.tsx')).DocumentFormPage,
  }),
  documentDetail: async () => ({
    Component: (await import('../features/documents/DocumentPage.tsx')).DocumentPage,
  }),
  more: async () => ({ Component: (await import('../features/more/MorePage.tsx')).MorePage }),
  team: async () => ({ Component: (await import('../features/more/TeamPage.tsx')).TeamPage }),
  sync: async () => ({ Component: (await import('../features/more/SyncPage.tsx')).SyncPage }),
  profile: async () => ({
    Component: (await import('../features/more/ProfilePage.tsx')).ProfilePage,
  }),
  notifications: async () => ({
    Component: (await import('../features/more/NotificationsPage.tsx')).NotificationsPage,
  }),
  support: async () => ({
    Component: (await import('../features/more/SupportPage.tsx')).SupportPage,
  }),
  platform: async () => ({
    Component: (await import('../features/more/PlatformPage.tsx')).PlatformPage,
  }),
} satisfies Record<string, Loader>;

let prefetched = false;

/**
 * Loads every screen in the background once the app is idle, so a field agent who
 * loses signal can still open any screen (the service worker covers installed PWAs;
 * this also covers the first visit and browsers that block service workers).
 */
export function prefetchScreens() {
  if (prefetched || typeof window === 'undefined') return;
  prefetched = true;
  const run = () => {
    void Promise.allSettled(Object.values(screens).map((load) => load())).then(() => {
      // Lets tests (and diagnostics) know the app can now open every screen offline
      document.documentElement.dataset.screens = 'ready';
    });
  };
  // Safari has no requestIdleCallback
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}
