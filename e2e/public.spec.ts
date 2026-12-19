// M10: an agent shares a property; anyone opens its public page without signing in, sees the
// listing but not the address, and the page closes when sharing stops
import tr from '../apps/web/src/i18n/tr.json' with { type: 'json' };
import { expect, test } from './support.ts';

// A 2×2 PNG; the app re-encodes it as JPEG before upload
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==',
  'base64',
);

test('a shared property has a public page without the address', async ({
  page,
  browser,
  user: _user,
}) => {
  // The phone in the profile is what visitors call
  await page.goto('/daha-fazla/profil');
  await page.getByLabel(tr.profile.phone).fill('0532 111 22 33');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByText(tr.common.saved)).toBeVisible();

  await page.goto('/portfoy/yeni');
  await page.getByLabel(tr.property.priceSale).fill('3.750.000');
  await page.getByLabel(tr.property.title).fill('Bahçeli müstakil ev');
  await page.getByLabel(tr.property.address).fill('Gizli Sokak No: 7');
  await page.getByLabel(tr.property.province, { exact: true }).selectOption({ label: 'İstanbul' });
  await page.getByLabel(tr.property.district, { exact: true }).selectOption({ label: 'Kadıköy' });
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bahçeli müstakil ev');
  await page
    .getByLabel(tr.photos.add)
    .setInputFiles({ name: 'bahce.png', mimeType: 'image/png', buffer: png }, { timeout: 20_000 });
  await expect(page.getByRole('img', { name: tr.photos.alt.replace('{n}', '1') })).toBeVisible();

  // Sharing needs the property on the server; the section appears once it is synced
  await page.getByRole('button', { name: tr.share.create }).click({ timeout: 20_000 });
  const link = page.getByRole('link', { name: /\/p\/[0-9a-f]{16}$/ });
  await expect(link).toBeVisible();
  await expect(page.getByRole('img', { name: tr.share.qrAlt })).toBeVisible();
  const url = (await link.textContent()) ?? '';

  // A visitor: a fresh browser with no session
  const visitor = await browser.newContext();
  const guest = await visitor.newPage();
  await guest.goto(url);
  await expect(guest.getByRole('heading', { level: 1 })).toHaveText('Bahçeli müstakil ev');
  await expect(guest.getByText('3.750.000 TL')).toBeVisible();
  await expect(guest.getByText('Kadıköy, İstanbul')).toBeVisible();
  await expect(guest.getByText('Gizli Sokak')).toHaveCount(0);
  await expect(guest.getByRole('link', { name: '0532 111 22 33' })).toHaveAttribute(
    'href',
    'tel:+905321112233',
  );
  // The photo comes from the private bucket through a short-lived link
  const photo = guest.getByRole('img', { name: 'Bahçeli müstakil ev 1' });
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBe(2);

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: tr.share.stop }).click();
  await expect(page.getByRole('button', { name: tr.share.create })).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole('heading', { name: tr.publicPage.goneTitle })).toBeVisible();
  await visitor.close();
});

test('an agent adds and removes property photos', async ({ page, user: _user }) => {
  await page.goto('/portfoy/yeni');
  await page.getByLabel(tr.property.priceSale).fill('2.100.000');
  await page.getByLabel(tr.property.title).fill('Fotoğraflı daire');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fotoğraflı daire');

  await page
    .getByLabel(tr.photos.add)
    .setInputFiles({ name: 'salon.png', mimeType: 'image/png', buffer: png }, { timeout: 20_000 });
  const photo = page.getByRole('img', { name: tr.photos.alt.replace('{n}', '1') });
  await expect(photo).toBeVisible();
  // The signed link serves the stored JPEG
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBe(2);

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: tr.photos.remove.replace('{n}', '1') }).click();
  await expect(photo).toHaveCount(0);
});
