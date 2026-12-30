import { test, expect, loginAndWaitForForecast, historySettled } from './fixture.js';

/**
 * A lazy chunk that does not arrive (a stale tab after a deploy, poor signal) takes down only the surface that wanted
 * it. The request is really aborted: the service worker is blocked in this suite, so nothing can answer from a
 * precache, and each route is installed before the page asks for the chunk (the map's is preloaded on idle).
 */
const abortChunk = async (page, chunk) => {
  let aborted = 0;
  await page.route(chunk, (route) => {
    aborted += 1;
    return route.abort();
  });
  return () => aborted;
};

/** What an aborted chunk is expected to log: the browser's own line, the boundary's, and React's report of it. */
const expectFailedLoad = (hygiene) => {
  hygiene.expect({ kind: 'console', match: /Failed to load resource|Lazy chunk failed to load|dynamically imported module/ });
};

test('Find\'s chunk aborted: Find says so and the screen stays', async ({ page, hygiene }) => {
  expectFailedLoad(hygiene);
  const aborted = await abortChunk(page, /\/assets\/PlanSearch-[^/]*\.js$/);
  await loginAndWaitForForecast(page);

  const find = page.getByTestId('window-first-search');
  await find.click();

  const dialog = page.getByRole('dialog', { name: 'Search' });
  await expect(dialog).toContainText('Couldn\'t load Search. Check your connection, then reload.');
  await expect(dialog.getByRole('button', { name: 'Reload' })).toBeFocused();
  expect(aborted()).toBeGreaterThan(0);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(find).toBeFocused();
  await expect(page.getByTestId('wf-heat-strip')).toBeVisible();
  await expect(page.getByTestId('plan-error')).toHaveCount(0);

  await find.click();
  await expect(dialog).toBeVisible();
  await historySettled(page, 1);
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('this-week')).toBeVisible();
});

test('the map chunk aborted: the view says so, and closing it returns to This week', async ({ page, hygiene }) => {
  expectFailedLoad(hygiene);
  const aborted = await abortChunk(page, /\/assets\/WindowFirstMapPane-[^/]*\.js$/);
  await loginAndWaitForForecast(page);

  // A heat card is the door; `openMapView` also waits for the pane, which is never coming.
  await page.getByTestId('wf-heat-card').filter({ visible: true }).nth(2).click();

  const view = page.getByTestId('map-screen');
  await expect(view.getByRole('alert')).toHaveText('Couldn\'t load the map. Check your connection, then reload.');
  await expect(view.getByRole('button', { name: 'Reload' })).toBeVisible();
  expect(aborted()).toBeGreaterThan(0);

  await page.getByTestId('map-screen-close').click();
  await expect(view).toBeHidden();
  await expect(page.getByTestId('wf-heat-strip')).toBeVisible();
  await expect(page.getByTestId('plan-error')).toHaveCount(0);
});
