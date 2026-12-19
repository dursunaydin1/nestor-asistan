import { describe, expect, it, vi } from 'vitest';
import { deliver, renderEmail, type DueEmail } from './deliver.ts';

const row: DueEmail = {
  id: '11111111-1111-1111-1111-111111111111',
  kind: 'match',
  to_email: 'ayse@example.test',
  to_name: 'Ayşe <Danışman>',
  office_name: 'E2E Emlak',
  property_title: 'Moda’da 3+1',
};
const env = {
  supabaseUrl: 'http://db.test',
  serviceKey: 'service',
  resendKey: 're_test',
  from: 'Nestor <bildirim@example.test>',
  appUrl: 'https://app.example.test/',
};

describe('renderEmail', () => {
  it('names the property and the office, links to the app and escapes HTML', () => {
    const mail = renderEmail(row, env.appUrl);
    expect(mail.subject).toBe('Yeni eşleşme · E2E Emlak');
    expect(mail.text).toContain('Moda’da 3+1, açtığınız bir müşteri talebiyle eşleşti.');
    expect(mail.text).toContain('https://app.example.test/daha-fazla/bildirimler');
    expect(mail.html).toContain('Ayşe &lt;Danışman&gt;');
    expect(mail.html).not.toContain('<Danışman>');
  });

  it('falls back for a missing property and an unknown kind', () => {
    expect(renderEmail({ ...row, property_title: null }, env.appUrl).text).toContain(
      'Bir portföy, açtığınız',
    );
    expect(renderEmail({ ...row, kind: 'new_thing' }, env.appUrl).subject).toBe(
      'Yeni bildirim · E2E Emlak',
    );
  });
});

describe('deliver', () => {
  it('sends each claimed mail once and reports successes and failures back', async () => {
    const second = {
      ...row,
      id: '22222222-2222-2222-2222-222222222222',
      to_email: 'x@example.test',
    };
    const finished: unknown[] = [];
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/rpc/claim_due_emails')) return Response.json([row, second]);
      if (target.endsWith('/rpc/finish_email')) {
        finished.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      }
      const body = JSON.parse(String(init?.body)) as { to: string[] };
      return body.to[0] === row.to_email
        ? Response.json({ id: 'sent' })
        : new Response('domain not verified', { status: 403 });
    });

    const result = await deliver(env, fetchFn as typeof fetch);

    expect(result).toEqual({ claimed: 2, sent: 1, failed: 1, released: 0, unrecorded: 0 });
    const resendCall = fetchFn.mock.calls.find(([url]) => String(url).includes('resend'));
    expect((resendCall?.[1]?.headers as Record<string, string>)['Idempotency-Key']).toBe(
      `notification-${row.id}`,
    );
    expect(finished).toEqual([
      { p_id: row.id, p_error: null },
      { p_id: second.id, p_error: 'Resend HTTP 403: domain not verified' },
    ]);
  });

  it('records an unreachable Resend as a failure instead of stopping the batch', async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.endsWith('/rpc/claim_due_emails')) return Response.json([row]);
      if (target.endsWith('/rpc/finish_email')) return new Response(null, { status: 204 });
      throw new TypeError('network down');
    });
    expect(await deliver(env, fetchFn as typeof fetch)).toEqual({
      claimed: 1,
      sent: 0,
      failed: 1,
      released: 0,
      unrecorded: 0,
    });
  });

  it('keeps sending when one result cannot be recorded', async () => {
    const second = { ...row, id: '22222222-2222-2222-2222-222222222222' };
    let finishes = 0;
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.endsWith('/rpc/claim_due_emails')) return Response.json([row, second]);
      if (target.endsWith('/rpc/finish_email')) {
        finishes++;
        return new Response(null, { status: finishes === 1 ? 500 : 204 });
      }
      return Response.json({ id: 'sent' });
    });
    expect(await deliver(env, fetchFn as typeof fetch)).toEqual({
      claimed: 2,
      sent: 2,
      failed: 0,
      released: 0,
      unrecorded: 1,
    });
  });

  it('gives back the mails it has no time left for', async () => {
    const rows = [1, 2, 3].map((n) => ({ ...row, id: `${n}`.repeat(8) }));
    const released: unknown[] = [];
    let clock = 0;
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/rpc/claim_due_emails')) return Response.json(rows);
      if (target.endsWith('/rpc/release_emails')) {
        released.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      }
      if (target.endsWith('/rpc/finish_email')) return new Response(null, { status: 204 });
      clock += 15_000; // each send is slow
      return Response.json({ id: 'sent' });
    });
    const result = await deliver(env, fetchFn as typeof fetch, () => clock);
    expect(result).toMatchObject({ claimed: 3, sent: 2, released: 1 });
    expect(released).toEqual([{ p_ids: ['33333333'] }]);
  });

  it('stops when the queue cannot be read', async () => {
    const fetchFn = vi.fn(async () => new Response('nope', { status: 500 }));
    await expect(deliver(env, fetchFn as typeof fetch)).rejects.toThrow('claim_due_emails');
  });
});
