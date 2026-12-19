// AI drafts and summaries (see assist.ts). Called by the signed-in app with the user's JWT; the
// allowance is counted in the database under that user. ANTHROPIC_API_KEY is set with
// `supabase secrets set` and never reaches the browser. See README "Yapay zekâ".
import Anthropic from 'npm:@anthropic-ai/sdk@1.22.0';
import { assist, type Generated, type Quota } from './assist.ts';

const model = 'claude-opus-5-5';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

async function rpc(base: string, anonKey: string, jwt: string, name: string): Promise<Response> {
  return await fetch(`${base}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: jwt, 'Content-Type': 'application/json' },
    body: '{}',
  });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return json({ error: 'method' }, 405);

  const base = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
  if (!apiKey) return json({ error: 'not_configured' }, 503);
  const jwt = request.headers.get('Authorization') ?? '';
  if (!jwt.startsWith('Bearer ')) return json({ error: 'forbidden' }, 401);

  // Retries and timeouts are the SDK's own; one call stays well inside the function's time limit
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });

  const takeUnit = async (): Promise<Quota> => {
    const response = await rpc(base, anonKey, jwt, 'use_ai_request');
    if (response.ok) return { remaining: (await response.json()) as number | null };
    const error = (await response.json().catch(() => ({}))) as { message?: string };
    if (error.message === 'ai_limit_reached') return { error: 'limit' };
    if (error.message === 'ai_not_allowed' || response.status === 401) {
      return { error: 'not_allowed' };
    }
    return { error: 'failed' };
  };

  const giveBackUnit = async () => {
    await rpc(base, anonKey, jwt, 'refund_ai_request');
  };

  const generate = async (system: string, user: string): Promise<Generated> => {
    const message = await client.beta.messages.create({
      model,
      max_tokens: 8000,
      // Short Turkish drafts: low effort is enough and keeps the wait short
      output_config: { effort: 'low' },
      // If the model declines (a false positive on a harmless listing), another model answers
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages: [{ role: 'user', content: user }],
    });
    if (message.stop_reason === 'refusal') return { refused: true };
    const text = message.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('')
      .trim();
    return text ? { text } : { empty: true };
  };

  const body = await request.json().catch(() => null);
  const result = await assist({ takeUnit, giveBackUnit, generate }, body);
  return json(result.body, result.status);
});
