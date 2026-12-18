// FR-PLT: the platform admin answers a support ticket and changes an office's plan and status;
// the office's user sees the answer
import { randomUUID } from 'node:crypto';
import tr from '../apps/web/src/i18n/tr.json' with { type: 'json' };
import { createUser, expect, insertAs, makePlatformAdmin, rpc, signIn, test } from './support.ts';

// One card of the screen (cards are the rounded, bordered boxes)
const card = 'div.rounded-2xl.border';

test('the platform admin answers support and manages an office', async ({
  page,
  browser,
  user,
}) => {
  // Another office, with a question
  const officeName = `Ofis ${randomUUID().slice(0, 8)}`;
  const other = await createUser();
  await rpc(other, 'create_office', { p_office_name: officeName, p_user_name: 'Zeynep Yönetici' });
  const subject = `Soru ${randomUUID().slice(0, 8)}`;
  await insertAs(other, 'support_tickets', { subject, message: 'Paket nasıl yükselir?' });

  // An ordinary user does not see the platform screen
  await page.goto('/daha-fazla');
  await expect(page.getByRole('link', { name: tr.more.support })).toBeVisible();
  await expect(page.getByRole('link', { name: tr.more.platform })).toHaveCount(0);

  await makePlatformAdmin(user);
  await page.reload();
  await page.getByRole('link', { name: tr.more.platform }).click();

  const ticket = page.locator(card, { hasText: subject });
  await expect(ticket.getByText(`Zeynep Yönetici · ${officeName}`, { exact: false })).toBeVisible();
  await ticket.getByLabel(tr.platform.answer).fill('Ayarlar > Paket bölümünden');
  await ticket.getByRole('button', { name: tr.platform.reply }).click();
  // The answer shows on this ticket (other runs may have answered theirs the same way)
  await expect(
    ticket.getByRole('paragraph').filter({ hasText: 'Ayarlar > Paket bölümünden' }),
  ).toBeVisible();
  await expect(ticket.getByLabel(tr.platform.answer)).toHaveValue('');

  const office = page.locator(card, { has: page.getByText(officeName, { exact: true }) });
  await office.getByLabel(tr.more.plan).selectOption('standard');
  await office.getByLabel(tr.platform.status).selectOption('suspended');
  await office.getByRole('button', { name: tr.common.save }).click();
  await expect(office.getByText(tr.officeStatus.suspended, { exact: true }).first()).toBeVisible();
  await expect(office.getByLabel(tr.more.plan)).toHaveValue('standard');

  // The sender reads the answer
  const sender = await browser.newContext();
  const senderPage = await sender.newPage();
  await signIn(senderPage, other);
  await senderPage.goto('/daha-fazla/destek');
  await expect(senderPage.getByText('Ayarlar > Paket bölümünden')).toBeVisible();
  await expect(senderPage.getByText(tr.supportStatus.answered)).toBeVisible();
  await sender.close();
});
