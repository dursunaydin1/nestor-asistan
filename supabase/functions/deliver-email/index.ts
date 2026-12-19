// Called once a minute by the database (app.kick_email_delivery) when a notification e-mail is
// due. Not for browsers: the caller must send the shared token from Vault (email_delivery_token),
// which is also set here as the EMAIL_DELIVERY_TOKEN secret. See README "E-posta bildirimleri".
//
// No package imports: plain REST calls, so the function boots without fetching packages.
import { deliver } from './deliver.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Constant-time comparison, so the token cannot be guessed one character at a time
function sameToken(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);

  const token = Deno.env.get('EMAIL_DELIVERY_TOKEN') ?? '';
  if (token.length < 32 || !sameToken(request.headers.get('x-delivery-token') ?? '', token)) {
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
