import { test, expect } from './fixture.js';

/**
 * An emailed link opened in a tab already on its page changes only the fragment, so nothing reloads: the app has to
 * read it from the address. Only a real browser shows that no load happens. Nothing is submitted; the tokens are fake.
 */

/** Opens `url` over the current page and checks that it stayed the same document, with the fragment gone. */
async function openOver(page, url, path) {
  await page.evaluate(() => { window.sameDocument = true; });
  await page.goto(url);
  await expect.poll(() => page.url()).toBe(new URL(path, page.url()).href);
  expect(await page.evaluate(() => window.sameDocument)).toBe(true);
}

test('a reset link opened over the sign-in page on /reset opens the reset form', async ({ page }) => {
  await page.goto('/reset');
  await expect(page.getByTestId('login-submit')).toBeVisible();

  await openOver(page, '/reset#token=fake-e2e-reset', '/reset');

  await expect(page.getByTestId('reset-form')).toBeVisible();
});

test('an invitation opened over the sign-in page on /register opens registration', async ({ page }) => {
  await page.goto('/register');
  await expect(page.getByTestId('login-submit')).toBeVisible();

  await openOver(page, '/register#invite=fake-e2e-invite', '/register');

  await expect(page.getByTestId('register-form')).toBeVisible();
});
