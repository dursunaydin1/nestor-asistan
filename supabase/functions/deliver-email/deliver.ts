// Sends due notification e-mails through Resend. Pure apart from the injected fetch, so the same
// code runs in the edge function and in unit tests. The database decides who gets what and when
// (claim_due_emails); this only renders and sends, then reports each result back (finish_email).

export type DueEmail = {
  id: string;
  kind: string;
  to_email: string;
  to_name: string;
  office_name: string;
  property_title: string | null;
};

export type DeliveryEnv = {
  supabaseUrl: string;
  serviceKey: string;
  resendKey: string;
  from: string;
  appUrl: string;
  resendUrl?: string;
};

export type DeliveryResult = { claimed: number; sent: number; failed: number };

type Fetch = typeof fetch;

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

// Mails leave our systems, so they name no client and no phone number: the app shows the rest
export function renderEmail(row: DueEmail, appUrl: string) {
  const property = row.property_title ?? 'Bir portföy';
  const lines: Record<string, { subject: string; body: string }> = {
    match: {
      subject: 'Yeni eşleşme',
      body: `${property}, açtığınız bir müşteri talebiyle eşleşti.`,
    },
    property_match: {
      subject: 'Portföyünüz eşleşti',
      body: `${property} portföyünüz bir müşteri talebiyle eşleşti.`,
    },
    change_request: {
      subject: 'Portföy için düzeltme isteği',
      body: `Bir ekip arkadaşınız ${property} için düzeltme istedi.`,
    },
    phone_conflict: {
      subject: 'Telefon numarası çakışması',
      body: 'Bir ekip arkadaşınız, başka bir danışmanın kayıtlı müşterisinin telefon numarasını eklemek istedi.',
    },
  };
  const { subject, body } = lines[row.kind] ?? {
    subject: 'Yeni bildirim',
    body: 'Yeni bir bildiriminiz var.',
  };
  const link = `${appUrl.replace(/\/+$/, '')}/daha-fazla/bildirimler`;
  const settings = `${appUrl.replace(/\/+$/, '')}/daha-fazla/profil`;
  const greeting = `Merhaba ${row.to_name},`;
  const footer = `${row.office_name} · Nestor Asistan. E-posta bildirimlerini profilinizden kapatabilirsiniz: ${settings}`;
  const text = `${greeting}\n\n${body}\n\nAyrıntılar: ${link}\n\n—\n${footer}\n`;
  const html =
    `<p>${escapeHtml(greeting)}</p>` +
    `<p>${escapeHtml(body)}</p>` +
    `<p><a href="${escapeHtml(link)}">Bildirimi aç</a></p>` +
    `<hr><p style="color:#666;font-size:12px">${escapeHtml(row.office_name)} · Nestor Asistan. ` +
    `E-posta bildirimlerini <a href="${escapeHtml(settings)}">profilinizden</a> kapatabilirsiniz.</p>`;
  return { subject: `${subject} · ${row.office_name}`, text, html };
}

async function rpc(env: DeliveryEnv, fetchFn: Fetch, name: string, body: unknown) {
  const response = await fetchFn(`${env.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: env.serviceKey,
      Authorization: `Bearer ${env.serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response;
}

export async function deliver(env: DeliveryEnv, fetchFn: Fetch = fetch): Promise<DeliveryResult> {
  const claimed = (await (
    await rpc(env, fetchFn, 'claim_due_emails', { p_limit: 50 })
  ).json()) as DueEmail[];
  const result: DeliveryResult = { claimed: claimed.length, sent: 0, failed: 0 };

  for (const row of claimed) {
    const mail = renderEmail(row, env.appUrl);
    let error: string | null = null;
    try {
      const response = await fetchFn(env.resendUrl ?? 'https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.resendKey}`,
          'Content-Type': 'application/json',
          // A retry after a lost answer must not send the same mail twice
          'Idempotency-Key': `notification-${row.id}`,
        },
        body: JSON.stringify({ from: env.from, to: [row.to_email], ...mail }),
      });
      if (!response.ok) {
        error = `Resend HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`;
      }
    } catch (cause) {
      error = `Resend unreachable: ${String(cause).slice(0, 300)}`;
    }
    await rpc(env, fetchFn, 'finish_email', { p_id: row.id, p_error: error });
    if (error) result.failed++;
    else result.sent++;
  }
  return result;
}
