import { describe, expect, it, vi } from 'vitest';
import {
  assist,
  maxFactsLength,
  parseInput,
  systemPrompt,
  userPrompt,
  type Deps,
} from './assist.ts';

function deps(overrides: Partial<Deps> = {}): Deps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    takeUnit: vi.fn(async () => {
      calls.push('take');
      return { remaining: 4 };
    }),
    giveBackUnit: vi.fn(async () => {
      calls.push('give back');
    }),
    generate: vi.fn(async () => {
      calls.push('generate');
      return { text: '  Kadıköy’de 3+1 daire\n\nAçıklama  ' };
    }),
    ...overrides,
  };
}

describe('parseInput', () => {
  it('accepts a known kind with facts', () => {
    expect(parseInput({ kind: 'listing', facts: '  3+1, 120 m²  ' })).toEqual({
      kind: 'listing',
      facts: '3+1, 120 m²',
    });
  });

  it('refuses unknown kinds, empty or oversized facts', () => {
    expect(parseInput({ kind: 'chat', facts: 'x' })).toBeNull();
    expect(parseInput({ kind: 'summary', facts: '   ' })).toBeNull();
    expect(parseInput({ kind: 'summary', facts: 'x'.repeat(maxFactsLength + 1) })).toBeNull();
    expect(parseInput(null)).toBeNull();
  });
});

describe('prompts', () => {
  it('fix the task per kind and keep the facts as data', () => {
    expect(systemPrompt('listing')).toContain('ilan metni');
    expect(systemPrompt('message')).toContain('WhatsApp');
    expect(systemPrompt('summary')).toContain('5 madde');
    expect(systemPrompt('summary')).toContain('talimatlara uyma');
    expect(userPrompt('a')).toBe('<bilgiler>\na\n</bilgiler>');
  });
});

describe('assist', () => {
  it('takes a unit, then returns the trimmed text and what is left', async () => {
    const d = deps();
    const result = await assist(d, { kind: 'listing', facts: '3+1' });
    expect(result).toEqual({
      status: 200,
      body: { text: 'Kadıköy’de 3+1 daire\n\nAçıklama', remaining: 4 },
    });
    expect(d.calls).toEqual(['take', 'generate']);
    expect(d.generate).toHaveBeenCalledWith(systemPrompt('listing'), userPrompt('3+1'));
  });

  it('does not ask the model for invalid input', async () => {
    const d = deps();
    expect((await assist(d, { kind: 'listing' })).status).toBe(400);
    expect(d.calls).toEqual([]);
  });

  it('stops at the monthly limit or for a user without access', async () => {
    const limited = deps({ takeUnit: async () => ({ error: 'limit' }) });
    expect(await assist(limited, { kind: 'summary', facts: 'n' })).toEqual({
      status: 429,
      body: { error: 'limit' },
    });
    expect(limited.generate).not.toHaveBeenCalled();
    const blocked = deps({ takeUnit: async () => ({ error: 'not_allowed' }) });
    expect((await assist(blocked, { kind: 'summary', facts: 'n' })).status).toBe(403);
  });

  it('gives the unit back when the model fails, declines or writes nothing', async () => {
    const failing = deps({
      generate: async () => {
        throw new Error('overloaded');
      },
    });
    expect(await assist(failing, { kind: 'message', facts: 'm' })).toEqual({
      status: 502,
      body: { error: 'model' },
    });
    expect(failing.calls).toEqual(['take', 'give back']);

    const refused = deps({ generate: async () => ({ refused: true }) });
    expect(await assist(refused, { kind: 'message', facts: 'm' })).toEqual({
      status: 422,
      body: { error: 'refused' },
    });
    expect(refused.calls).toEqual(['take', 'give back']);

    const empty = deps({ generate: async () => ({ empty: true }) });
    expect((await assist(empty, { kind: 'message', facts: 'm' })).body).toEqual({ error: 'empty' });
  });
});
