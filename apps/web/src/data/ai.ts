// Calls the ai-assist edge function (drafts and summaries). Online only; the model key and the
// monthly allowance live on the server.
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase.ts';

export type AiKind = 'listing' | 'message' | 'summary';

export type AiFailure = 'offline' | 'limit' | 'not_allowed' | 'unconfigured' | 'refused' | 'failed';

export type AiResult =
  { ok: true; text: string; remaining: number | null } | { ok: false; reason: AiFailure };

export async function askAi(kind: AiKind, facts: string): Promise<AiResult> {
  if (!navigator.onLine) return { ok: false, reason: 'offline' };
  const { data, error } = await supabase.functions.invoke<{
    text: string;
    remaining: number | null;
  }>('ai-assist', { body: { kind, facts } });
  if (!error && data?.text) return { ok: true, text: data.text, remaining: data.remaining };
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (response.status === 429) return { ok: false, reason: 'limit' };
    if (response.status === 403 || response.status === 401) {
      return { ok: false, reason: 'not_allowed' };
    }
    if (response.status === 503) return { ok: false, reason: 'unconfigured' };
    if (body?.error === 'refused' || body?.error === 'empty') {
      return { ok: false, reason: 'refused' };
    }
  }
  return { ok: false, reason: 'failed' };
}
