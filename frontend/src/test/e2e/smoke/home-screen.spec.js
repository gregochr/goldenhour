import {
  test, expect, TURNSTILE_STUB, USERS,
} from './fixture.js';
import { pinnedNow } from './pinned-clock.js';

/**
 * PhotoCast added to a phone's home screen keeps its own storage, apart from the browser's
 * (docs/engineering/foldable-layout-plan.md §7.2). An emailed link opens in the browser and finishes there, signed in
 * there; the app has no trace of it and the reader signs in inside the app. Two browser contexts stand for the two: what
 * a phone itself does with the link and the storage only a phone can show.
 */

/** A real session, so that the page the link finishes on can load the app with it. */
async function session(page) {
  const response = await page.request.post('/api/auth/login', {
    data: { ...USERS.pro, turnstileToken: 'e2e-token' },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

/** The home-screen app: a context of its own, opened at the manifest's start url. */
async function openApp(browser, baseURL) {
  const context = await browser.newContext({ baseURL, viewport: { width: 382, height: 580 } });
  await context.clock.install({ time: pinnedNow() });
  await context.route('https://challenges.cloudflare.com/turnstile/v0/api.js', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: TURNSTILE_STUB }));
  const app = await context.newPage();
  await app.goto('/');
  return { context, app };
}

async function expectSignedOut(app) {
  await app.reload();
  await expect(app.getByTestId('login-submit')).toBeVisible();
  expect(await app.evaluate(() => window.localStorage.getItem('goldenhour_token'))).toBeNull();
}

async function signInInside(app) {
  await app.getByTestId('login-username').fill(USERS.pro.username);
  await app.getByTestId('login-password').fill(USERS.pro.password);
  await app.getByTestId('login-submit').click();
  await expect(app.getByTestId('window-first-shell')).toBeVisible();
}

test('a reset link finishes in the browser, and the app signs in on its own', async ({ page, browser, baseURL }) => {
  const tokens = await session(page);
  await page.route('**/api/auth/reset-password', (route) => route.fulfill({ json: tokens }));
  const { context, app } = await openApp(browser, baseURL);
  await expect(app.getByTestId('login-submit')).toBeVisible();

  await page.goto('/reset#token=fake-e2e-reset');
  await page.getByTestId('reset-new-password').fill('A-new-Passw0rd!x');
  await page.getByTestId('reset-confirm-password').fill('A-new-Passw0rd!x');
  await page.getByTestId('reset-submit').click();
  await expect(page.getByTestId('window-first-shell')).toBeVisible();

  await expectSignedOut(app);
  await signInInside(app);
  await context.close();
});

test('verification and invitation links open in the browser and leave the app signed out', async ({ page, browser, baseURL }) => {
  const tokens = await session(page);
  await page.route('**/api/auth/verify-email', (route) => route.fulfill({
    json: {
      userId: 1, verified: true, setupToken: 'fake-e2e-setup', username: 'pro',
    },
  }));
  await page.route('**/api/auth/set-password', (route) => route.fulfill({ json: tokens }));
  const { context, app } = await openApp(browser, baseURL);

  await page.goto('/register#invite=fake-e2e-invite');
  await expect(page.getByTestId('register-form')).toBeVisible();
  await expectSignedOut(app);

  await page.goto('/verify-email#token=fake-e2e-verify');
  await page.getByTestId('set-password-form').locator('#sp-password').fill('A-new-Passw0rd!x');
  await page.getByTestId('set-password-form').locator('#sp-confirm').fill('A-new-Passw0rd!x');
  await page.getByTestId('sp-submit').click();
  // The account is signed in here, in the browser.
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem('goldenhour_token'))).not.toBeNull();
  await expectSignedOut(app);
  await context.close();
});
