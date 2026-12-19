// The daily loop: customer, property, request, query; offline writes reach the server later
import tr from '../apps/web/src/i18n/tr.json' with { type: 'json' };
import { expect, test } from './support.ts';

test('adds a customer with a contact note and a reminder', async ({ page, user: _user }) => {
  await page.goto('/musteriler/yeni');
  await page.getByLabel(tr.person.name).fill('Mehmet Yılmaz');
  await page.getByLabel(tr.person.phone1, { exact: true }).fill('0532 111 22 33');
  await page.getByLabel(tr.person.email).fill('BAD');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByText(tr.validation.email)).toBeVisible();

  await page.getByLabel(tr.person.email).fill('Mehmet@Example.test');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mehmet Yılmaz');
  await expect(page.getByText('0532 111 22 33')).toBeVisible();
  await expect(page.getByText('mehmet@example.test')).toBeVisible();

  await page.getByRole('button', { name: tr.person.addContact }).click();
  await page.getByLabel(tr.person.note).fill('Kadıköy’de 3+1 arıyor');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByText('Kadıköy’de 3+1 arıyor')).toBeVisible();

  await page.getByRole('button', { name: tr.person.addReminder }).click();
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByText(tr.reminderKinds.follow_up)).toBeVisible();

  // Reached the server: the header has nothing waiting
  await expect(page.getByRole('link', { name: /bekliyor/ })).toBeHidden({ timeout: 15_000 });

  await page.goto('/musteriler');
  await page.getByPlaceholder(tr.person.searchPlaceholder).fill('0532 111');
  await expect(page.getByRole('link', { name: /Mehmet Yılmaz/ })).toBeVisible();
  await page.getByPlaceholder(tr.person.searchPlaceholder).fill('başkası');
  await expect(page.getByRole('link', { name: /Mehmet Yılmaz/ })).toBeHidden();
});

test('adds a property with region and details, then finds it in Query', async ({
  page,
  user: _user,
}) => {
  await page.goto('/portfoy/yeni');
  await page.getByLabel(tr.property.priceSale).fill('4.250.000');
  await page.getByLabel(tr.property.title).fill('Moda’da deniz manzaralı 3+1');
  await page.getByLabel(tr.property.province, { exact: true }).selectOption({ label: 'İstanbul' });
  await page.getByLabel(tr.property.district, { exact: true }).selectOption({ label: 'Kadıköy' });
  await page
    .getByLabel(tr.property.neighborhood, { exact: true })
    .selectOption({ label: 'Caferağa' });
  await page.getByLabel(tr.property.rooms).selectOption('3+1');
  await page.getByLabel(tr.property.areaGross).fill('140');
  await page.getByLabel(tr.property.areaNet).fill('150');
  await page.getByLabel(tr.details.heating).selectOption({ label: tr.options.heating.combi });
  await page.getByLabel(tr.details.elevator).check();
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByText(tr.validation.netAboveGross)).toBeVisible();

  await page.getByLabel(tr.property.areaNet).fill('120');
  await page.getByLabel(tr.property.minPriceSale).fill('4.000.000');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Moda’da deniz manzaralı 3+1');
  await expect(page.getByText('4.250.000 TL').first()).toBeVisible();
  await expect(page.getByText('Caferağa, Kadıköy, İstanbul')).toBeVisible();
  await expect(page.getByText(tr.options.heating.combi)).toBeVisible();
  await expect(page.getByText('4.000.000 TL')).toBeVisible();
  // The server assigns the office-wide number
  await expect(page.getByText('#1', { exact: true })).toBeVisible({ timeout: 15_000 });
  // Once on the server the agent can ask for a listing text (not sent here: no model in tests)
  await expect(page.getByRole('button', { name: tr.ai.listing })).toBeVisible();

  await page.goto('/sorgula');
  await page.getByLabel(tr.property.province, { exact: true }).selectOption({ label: 'İstanbul' });
  await page.getByLabel(tr.property.district, { exact: true }).selectOption({ label: 'Kadıköy' });
  await expect(page.getByText('Moda’da deniz manzaralı 3+1')).toBeVisible();
  await page.getByLabel(tr.query.priceMax).fill('4.000.000');
  await expect(page.getByText(tr.query.noResults)).toBeVisible();
});

test('records a request with regions for a customer', async ({ page, user: _user }) => {
  await page.goto('/musteriler/yeni');
  await page.getByLabel(tr.person.name).fill('Zeynep Kaya');
  await page.getByRole('button', { name: tr.common.save }).click();
  await page.getByRole('link', { name: tr.person.addRequest }).click();

  await page.getByRole('button', { name: tr.transactions.rent, exact: true }).click();
  await page.getByRole('button', { name: tr.transactions.sale, exact: true }).click();
  await page.getByLabel(tr.request.budgetMax).fill('40.000');
  await page.getByRole('button', { name: '2+1' }).click();
  await page.getByLabel(tr.property.province, { exact: true }).selectOption({ label: 'İstanbul' });
  await page.getByLabel(tr.property.district, { exact: true }).selectOption({ label: 'Üsküdar' });
  await page.getByRole('button', { name: tr.request.addRegion }).click();
  await expect(page.getByText('Üsküdar, İstanbul')).toBeVisible();
  await page.getByLabel(tr.request.maxBuildingAge).fill('10');
  await page.getByLabel(tr.request.floorMin).fill('1');
  await page.getByLabel(tr.request.floorMax).fill('5');
  await page.getByRole('button', { name: tr.common.save }).click();

  await expect(page.getByRole('heading', { level: 1 })).toContainText(tr.transactions.rent);
  await expect(page.getByText('≤ 40.000 TL')).toBeVisible();
  const age = tr.request.maxAgeText.replace('{n}', '10');
  const floors = tr.request.floorRange.replace('{min}', '1').replace('{max}', '5');
  await expect(page.getByText(`${age} · ${floors}`)).toBeVisible();
  await expect(page.getByText('Üsküdar, İstanbul')).toBeVisible();
  await expect(page.getByRole('link', { name: /bekliyor/ })).toBeHidden({ timeout: 15_000 });
});

test('keeps working offline and sends the writes when back online', async ({
  page,
  context,
  user: _user,
}) => {
  await page.goto('/musteriler');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(tr.pages.customers.title);
  // The app loads every screen in the background once idle, so they open offline too
  await expect(page.locator('html')).toHaveAttribute('data-screens', 'ready', { timeout: 15_000 });

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.getByRole('button', { name: tr.create.open }).click();
  await page.getByRole('dialog').getByRole('button', { name: tr.create.person }).click();
  await page.getByLabel(tr.person.name).fill('Çevrimdışı Müşteri');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Çevrimdışı Müşteri');
  await expect(page.getByRole('link', { name: tr.sync.offline })).toBeVisible({ timeout: 15_000 });

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByRole('link', { name: tr.sync.offline })).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole('link', { name: /bekliyor/ })).toBeHidden({ timeout: 15_000 });

  // A fresh device of the same user pulls it from the server
  await page.evaluate(() => indexedDB.deleteDatabase('nestor'));
  await page.reload();
  await page.goto('/musteriler');
  await expect(page.getByRole('link', { name: /Çevrimdışı Müşteri/ })).toBeVisible({
    timeout: 15_000,
  });
});

test('the server matches a new request with a listing', async ({ page, user: _user }) => {
  test.setTimeout(150_000);
  await page.goto('/portfoy/yeni');
  await page.getByRole('button', { name: tr.transactions.sale, exact: true }).click();
  await page.getByRole('button', { name: tr.transactions.rent, exact: true }).click();
  await page.getByLabel(tr.property.priceRent).fill('35.000');
  await page.getByLabel(tr.property.title).fill('Kuzguncuk’ta bahçeli 2+1');
  await page.getByLabel(tr.property.province, { exact: true }).selectOption({ label: 'İstanbul' });
  await page.getByLabel(tr.property.district, { exact: true }).selectOption({ label: 'Üsküdar' });
  await page.getByLabel(tr.property.rooms).selectOption('2+1');
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kuzguncuk’ta bahçeli 2+1');

  await page.goto('/musteriler/yeni');
  await page.getByLabel(tr.person.name).fill('Selin Arslan');
  await page.getByRole('button', { name: tr.common.save }).click();
  await page.getByRole('link', { name: tr.person.addRequest }).click();
  await page.getByRole('button', { name: tr.transactions.rent, exact: true }).click();
  await page.getByRole('button', { name: tr.transactions.sale, exact: true }).click();
  await page.getByLabel(tr.request.budgetMax).fill('40.000');
  await page.getByRole('button', { name: '2+1' }).click();
  await page.getByLabel(tr.property.province, { exact: true }).selectOption({ label: 'İstanbul' });
  await page.getByLabel(tr.property.district, { exact: true }).selectOption({ label: 'Üsküdar' });
  await page.getByRole('button', { name: tr.request.addRegion }).click();
  await page.getByRole('button', { name: tr.common.save }).click();
  await expect(page.getByRole('link', { name: /bekliyor/ })).toBeHidden({ timeout: 15_000 });

  // The queue is drained once a minute; each reload syncs again
  const score = page.getByText(tr.request.score.replace('{n}', '100'));
  await expect(async () => {
    await page.reload();
    await expect(score).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 120_000, intervals: [5_000] });
  await expect(page.getByText('Kuzguncuk’ta bahçeli 2+1')).toBeVisible();
  await expect(page.getByRole('button', { name: tr.ai.message })).toBeVisible();

  await page
    .getByRole('navigation', { name: tr.nav.label })
    .getByRole('link', { name: tr.nav.today })
    .click();
  await expect(page.getByRole('heading', { name: tr.today.newMatches })).toBeVisible();

  // The match also arrives as an in-app notification, read once the list is opened
  await page.goto('/daha-fazla');
  const notifications = page.getByRole('link', { name: new RegExp(tr.more.notifications) });
  await expect(notifications).toContainText('1');
  await notifications.click();
  const message = tr.notifications.match
    .replace('{property}', 'Kuzguncuk’ta bahçeli 2+1')
    .replace('{person}', 'Selin Arslan');
  await page.getByRole('link', { name: message }).click();
  await expect(page.getByText('Kuzguncuk’ta bahçeli 2+1')).toBeVisible();
  await page.goto('/daha-fazla');
  await expect(page.getByRole('link', { name: tr.more.notifications, exact: true })).toBeVisible();
});
