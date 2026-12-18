// M10: photos of a public property page. They stay in the private media bucket; for an open
// page this returns links valid for one hour, so photos stop being reachable soon after the
// agent stops sharing. Which photos belong to an open page is decided in the database
// (public_property_photos), by the same rules as public_property().
//
// No imports: plain REST calls, so the function boots without fetching packages. It returns
// each link's path under /storage/v1; the browser joins it to the Supabase URL it already
// uses, because the URL this function sees may be an internal one.

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const linkSeconds = 60 * 60;

function reply(photos: string[], status = 200): Response {
  return new Response(JSON.stringify({ photos }), { status, headers });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return reply([], 405);

  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = body?.code;
  if (typeof code !== 'string' || !/^[0-9a-f]{16}$/.test(code)) return reply([], 400);

  const base = Deno.env.get('SUPABASE_URL') ?? '';
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const auth = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  const found = await fetch(`${base}/rest/v1/rpc/public_property_photos`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ p_code: code }),
  });
  if (!found.ok) return reply([], 500);
  const paths = (await found.json()) as unknown;
  if (!Array.isArray(paths) || paths.length === 0) return reply([]);

  const signed = await fetch(`${base}/storage/v1/object/sign/media`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ expiresIn: linkSeconds, paths }),
  });
  if (!signed.ok) return reply([], 500);
  const links = (await signed.json()) as { signedURL?: string | null }[];
  return reply(links.flatMap((link) => (link.signedURL ? [link.signedURL] : [])));
});
