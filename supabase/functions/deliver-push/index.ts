// Called once a minute by the database (app.kick_delivery) when a push is due. Not for
// browsers: the caller must send the shared delivery token. See README "Bildirim gönderimi".
//
// No package imports: Web Push is done with WebCrypto (../_shared/webpush.ts).
import { deliveryAllowed } from '../_shared/token.ts';
import { deliverPushes } from './deliver.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (!deliveryAllowed(request, Deno.env.get('DELIVERY_TOKEN'))) {
    return json({ error: 'forbidden' }, 403);
  }

  const settings = {
    SUPABASE_URL: Deno.env.get('SUPABASE_URL') ?? '',
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    VAPID_PUBLIC_KEY: Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    VAPID_PRIVATE_KEY: Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
    VAPID_SUBJECT: Deno.env.get('VAPID_SUBJECT') ?? '',
  };
  const missing = Object.entries(settings)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) return json({ error: 'not_configured', missing }, 503);

  try {
    return json(
      await deliverPushes({
        supabaseUrl: settings.SUPABASE_URL,
        serviceKey: settings.SUPABASE_SERVICE_ROLE_KEY,
        vapid: {
          publicKey: settings.VAPID_PUBLIC_KEY,
          privateKey: settings.VAPID_PRIVATE_KEY,
          subject: settings.VAPID_SUBJECT,
        },
      }),
    );
  } catch (error) {
    return json({ error: String(error) }, 500);
  }
});
