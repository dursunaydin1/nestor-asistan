// Called once a minute by the database (app.kick_delivery) when a notification e-mail is due.
// Not for browsers: the caller must send the shared delivery token. See README "Bildirim gönderimi".
//
// No package imports: plain REST calls, so the function boots without fetching packages.
import { deliveryAllowed } from '../_shared/token.ts';
import { deliver } from './deliver.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (!deliveryAllowed(request, Deno.env.get('DELIVERY_TOKEN'))) {
    return json({ error: 'forbidden' }, 403);
  }

  const env = {
    supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
    serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    resendKey: Deno.env.get('RESEND_API_KEY') ?? '',
    from: Deno.env.get('EMAIL_FROM') ?? '',
    appUrl: Deno.env.get('APP_URL') ?? '',
    resendUrl: Deno.env.get('RESEND_API_URL') || undefined,
  };
  const missing = Object.entries(env)
    .filter(([name, value]) => name !== 'resendUrl' && !value)
    .map(([name]) => name);
  if (missing.length > 0) return json({ error: 'not_configured', missing }, 503);

  try {
    return json(await deliver(env));
  } catch (error) {
    return json({ error: String(error) }, 500);
  }
});
