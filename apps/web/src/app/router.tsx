import { createBrowserRouter, Navigate } from 'react-router';
import { InvitePage } from '../features/auth/InvitePage.tsx';
import { AppShell } from './AppShell.tsx';
import { paths } from './paths.ts';
import { RouteError } from './RouteError.tsx';
import { screens } from './screens.ts';

export const router = createBrowserRouter([
  {
    path: paths.invite,
    errorElement: <RouteError />,
    Component: InvitePage,
  },
  // A shared property, for anyone (M10)
  {
    path: paths.publicProperty,
    errorElement: <RouteError />,
    lazy: async () => ({
      Component: (await import('../features/public/PublicPropertyPage.tsx')).PublicPropertyPage,
    }),
  },
  // Device check works before sign-in (ADR-0002)
  {
    path: paths.diagnostics,
    errorElement: <RouteError />,
    lazy: async () => ({
      Component: (await import('../features/diagnostics/DiagnosticsPage.tsx')).DiagnosticsPage,
    }),
  },
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    hydrateFallbackElement: null,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, element: <Navigate to={paths.today} replace /> },
          {
            path: paths.today,
            lazy: screens.today,
          },
          {
            path: paths.query,
            lazy: screens.query,
          },
          {
            path: paths.portfolio,
            lazy: screens.portfolio,
          },
          {
            path: paths.propertyNew,
            lazy: screens.propertyForm,
          },
          {
            path: '/portfoy/:id',
            lazy: screens.propertyDetail,
          },
          {
            path: '/portfoy/:id/duzenle',
            lazy: screens.propertyForm,
          },
          {
            path: paths.customers,
            lazy: screens.customers,
          },
          {
            path: paths.personNew,
            lazy: screens.personForm,
          },
          {
            path: '/musteriler/:id',
            lazy: screens.personDetail,
          },
          {
            path: '/musteriler/:id/duzenle',
            lazy: screens.personForm,
          },
          {
            path: paths.requestNew,
            lazy: screens.requestForm,
          },
          {
            path: '/talepler/:id',
            lazy: screens.requestDetail,
          },
          {
            path: '/talepler/:id/duzenle',
            lazy: screens.requestForm,
          },
          {
            path: paths.noteNew,
            lazy: screens.contactNote,
          },
          {
            path: paths.documentNew,
            lazy: screens.documentForm,
          },
          {
            path: '/belgeler/:id',
            lazy: screens.documentDetail,
          },
          {
            path: paths.more,
            lazy: screens.more,
          },
          {
            path: paths.team,
            lazy: screens.team,
          },
          {
            path: paths.sync,
            lazy: screens.sync,
          },
          {
            path: paths.profile,
            lazy: screens.profile,
          },
          {
            path: paths.notifications,
            lazy: screens.notifications,
          },
          {
            path: paths.support,
            lazy: screens.support,
          },
          {
            path: paths.platform,
            lazy: screens.platform,
          },
          {
            path: '*',
            element: <RouteError />,
            loader: () => {
              throw new Response(null, { status: 404 });
            },
          },
        ],
      },
    ],
  },
]);
