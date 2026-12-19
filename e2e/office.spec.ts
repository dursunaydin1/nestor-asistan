// Office tools that live online: support requests, plan usage, sign-in history and the price
// and status history of a listing
import tr from '../apps/web/src/i18n/tr.json' with { type: 'json' };
import { addColleague, expect, insertAs, selectAs, test } from './support.ts';

test('a user writes to support and sees the request', async ({ page, user: _user }) => {
  await page.goto('/daha-fazla');
  await page.getByRole('link', { name: tr.more.support }).click();
  await page.getByRole('button', { name: tr.support.send }).click();
  await expect(page.getByText(tr.validation.required).first()).toBeVisible();
  await page.getByLabel(tr.support.subject).fill('Fatura sorusu');
  await page.getByLabel(tr.support.message).fill('Paket yükseltme nasıl yapılır?');
  await page.getByRole('button', { name: tr.support.send }).click();
  await expect(page.getByText(tr.support.sent)).toBeVisible();
  await expect(page.getByText('Fatura sorusu')).toBeVisible();
  await expect(page.getByText(tr.supportStatus.open)).toBeVisible();
});

test('an admin sees plan usage and their sign-ins', async ({ page, user: _user }) => {
  await page.goto('/daha-fazla/ekip');
  await expect(page.getByText(tr.usage.title)).toBeVisible();
  await expect(page.getByRole('meter', { name: tr.usage.users })).toHaveAttribute(
    'aria-valuenow',
    '1',
  );

  await page.goto('/daha-fazla/profil');
  await expect(page.getByRole('heading', { name: tr.profile.logins })).toBeVisible();
  await expect(page.getByText(tr.profile.thisDevice, { exact: true })).toHaveCount(1);
});

test('a listing shows its price and status history', async ({ page, user: _user }) => {
  await page.goto('/portfoy/yeni');
  await page.getByLabel(tr.property.priceSale).fill('2.000.000');
  await page.getByLabel(tr.property.title).fill('Geçmişi olan daire');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Geçmişi olan daire');
  const detail = page.url();

  // History is read from the server, so wait for the listing to sync before changing it
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole('heading', { name: tr.history.title })).toBeVisible({
      timeout: 1_000,
    });
  }).toPass({ timeout: 20_000 });

  await page.goto(`${detail}/duzenle`);
  await page.getByLabel(tr.property.priceSale).fill('1.850.000');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Geçmişi olan daire');

  const change = `${tr.history.priceKinds.sale}: 2.000.000 TL → 1.850.000 TL`;
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(change)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
});

test('a colleague asks the agent to fix a listing', async ({ page, user }) => {
  await page.goto('/portfoy/yeni');
  await page.getByLabel(tr.property.priceSale).fill('2.500.000');
  await page.getByLabel(tr.property.title).fill('Düzeltilecek daire');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Düzeltilecek daire');
  const propertyId = page.url().split('/').pop() ?? '';
  // The request refers to the listing on the server, so wait for it to sync
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole('heading', { name: tr.history.title })).toBeVisible({
      timeout: 1_000,
    });
  }).toPass({ timeout: 20_000 });

  const colleague = await addColleague(user, 'Mehmet Danışman');
  await insertAs(colleague, 'property_change_requests', {
    property_id: propertyId,
    note: 'Fiyat 2.400.000 oldu',
  });

  await page.goto('/daha-fazla/bildirimler');
  const notice = tr.notifications.changeRequest
    .replace('{by}', 'Mehmet Danışman')
    .replace('{property}', 'Düzeltilecek daire');
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(notice)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByText(notice).click();

  await expect(page.getByRole('heading', { name: tr.changeRequests.title })).toBeVisible();
  await expect(page.getByText('Fiyat 2.400.000 oldu')).toBeVisible();
  await page.getByRole('button', { name: tr.changeRequests.done }).click();
  await expect(page.getByRole('heading', { name: tr.changeRequests.title })).toHaveCount(0);
});

test('a user chooses how notifications reach them', async ({ page, user: _user }) => {
  await page.goto('/daha-fazla/profil');
  const email = page.getByLabel(tr.notificationPrefs.email);
  const matches = page.getByLabel(tr.notificationPrefs.kindNames.match);
  await expect(page.getByLabel(tr.notificationPrefs.push)).toBeChecked();
  // This device: the test build has no VAPID key, so push shows as not set up yet; browsers
  // without Web Push (the iPhone emulation) say so instead
  await expect(page.getByText(tr.notificationPrefs.thisDevice)).toBeVisible();
  await expect(
    page
      .getByText(tr.notificationPrefs.deviceState.unconfigured)
      .or(page.getByText(tr.notificationPrefs.deviceState.unsupported)),
  ).toBeVisible();
  await expect(email).not.toBeChecked();
  await email.check();
  await matches.uncheck();
  // Saved on the server: still so after a reload
  await expect(async () => {
    await page.reload();
    await expect(page.getByLabel(tr.notificationPrefs.email)).toBeChecked({ timeout: 1_000 });
    await expect(page.getByLabel(tr.notificationPrefs.kindNames.match)).not.toBeChecked({
      timeout: 1_000,
    });
  }).toPass({ timeout: 10_000 });
});

test('a client keeps their status history', async ({ page, user }) => {
  await page.goto('/musteriler/yeni');
  await page.getByLabel(tr.person.name).fill('Selin Ak');
  await page.getByRole('button', { name: tr.common.save }).click();
  // The new client reaches the server before their status changes
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Selin Ak');
  await expect
    .poll(async () => (await selectAs(user, 'persons?select=id&name=eq.Selin%20Ak')).length, {
      timeout: 20_000,
    })
    .toBe(1);
  await page.getByLabel(tr.person.status).selectOption('offer');

  const change = `${tr.clientStatuses.new} → ${tr.clientStatuses.offer}`;
  await expect(async () => {
    await page.reload();
    await page.getByText(tr.person.statusHistory).click({ timeout: 1_000 });
    await expect(page.getByText(change)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
});
