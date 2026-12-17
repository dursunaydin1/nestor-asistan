import { expect, test } from '@playwright/test';
import tr from '../apps/web/src/i18n/tr.json' with { type: 'json' };
import { createUser, signIn } from './support.ts';

test('a signed-out visitor sees the e-mail code sign-in', async ({ page }) => {
  await page.goto('/bugun');
  await expect(page.getByRole('heading', { name: tr.auth.title })).toBeVisible();
  await expect(page.getByLabel(tr.auth.email)).toBeVisible();
  await expect(page.getByRole('navigation', { name: tr.nav.label })).toBeHidden();
});

test('a new user opens an office and lands on Today', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: tr.onboarding.title })).toBeVisible();

  await page.getByRole('button', { name: tr.onboarding.create }).click();
  await expect(page.getByText(tr.validation.required).first()).toBeVisible();

  await page.getByLabel(tr.onboarding.officeName).fill('Deniz Emlak');
  await page.getByLabel(tr.onboarding.yourName).fill('Ali Veli');
  await page.getByRole('button', { name: tr.onboarding.create }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(tr.pages.today.title);

  await page
    .getByRole('navigation', { name: tr.nav.label })
    .getByRole('link', { name: tr.nav.more })
    .click();
  await expect(page.getByText('Deniz Emlak')).toBeVisible();
  await expect(page.getByText(tr.roles.admin)).toBeVisible();

  await page.getByRole('button', { name: tr.more.signOut }).click();
  await expect(page.getByRole('heading', { name: tr.auth.title })).toBeVisible();
});

test('an invalid invitation can be left for opening an office', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await page.goto('/davet?t=gecersiz-davet');
  await expect(page.getByText(tr.invite.invalid)).toBeVisible();

  await page.getByRole('button', { name: tr.invite.dismiss }).click();
  await expect(page.getByRole('heading', { name: tr.onboarding.title })).toBeVisible();
  // The token is gone: a reload stays on onboarding
  await page.reload();
  await expect(page.getByRole('heading', { name: tr.onboarding.title })).toBeVisible();
});
