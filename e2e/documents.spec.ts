// Documents: a viewing record made from a customer's page, signed on screen and then frozen
import tr from '../apps/web/src/i18n/tr.json' with { type: 'json' };
import { expect, test } from './support.ts';

test('creates a viewing record and signs it', async ({ page, user: _user }) => {
  await page.goto('/portfoy/yeni');
  await page.getByLabel(tr.property.priceSale).fill('3.100.000');
  await page.getByLabel(tr.property.title).fill('Belge testi 2+1');
  await page.getByLabel(tr.property.province, { exact: true }).selectOption({ label: 'İstanbul' });
  await page.getByLabel(tr.property.district, { exact: true }).selectOption({ label: 'Kadıköy' });
  await page
    .getByLabel(tr.property.neighborhood, { exact: true })
    .selectOption({ label: 'Caferağa' });
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Belge testi 2+1');

  await page.goto('/musteriler/yeni');
  await page.getByLabel(tr.person.name).fill('Ayşe Demir');
  await page.getByLabel(tr.person.phone1, { exact: true }).fill('0533 222 33 44');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ayşe Demir');

  await page.getByRole('link', { name: tr.documents.newViewing }).click();
  await page.getByLabel(/Belge testi 2\+1/).check();
  await page.getByRole('button', { name: tr.documents.create }).click();
  await expect(page.getByRole('heading', { name: 'Yer Gösterme Belgesi' })).toBeVisible();
  await expect(page.getByText('Ayşe Demir').first()).toBeVisible();

  const pad = page.locator('canvas');
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (!box) throw new Error('signature pad not shown');
  await page.mouse.move(box.x + 20, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 60, { steps: 8 });
  await page.mouse.move(box.x + 200, box.y + 20, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('button', { name: tr.documents.saveSignature }).click();
  await expect(page.getByText(tr.documents.signedBadge)).toBeVisible();
  await expect(page.locator('canvas')).toBeHidden();
  await expect(page.getByRole('link', { name: /bekliyor/ })).toBeHidden({ timeout: 15_000 });
});
