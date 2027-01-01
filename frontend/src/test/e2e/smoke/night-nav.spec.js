/**
 * The Day / Night walks (night-nav-plan.md, PROMPT-B section 8): the switch and arrows by keyboard, Back, the screen
 * sizes in both themes, and a 320px phone with large text. The served nights and the reader's interests are injected,
 * so every night is offered whatever date the run falls on.
 */
import { test, expect, loginAndWaitForForecast, apiGet } from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

const LAST_NIGHT = 'Nights are forecast four days ahead';

function dayAfter(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Four nights, scored for the dark sky, the second with an aurora. */
async function serveNights(page) {
  const locations = await (await apiGet(page, '/api/locations')).json();
  const best = { locationId: locations[0].id, name: locations[0].name, rating: 4 };
  const block = { scored: true, verdict: 'WORTH_IT', best, byTier: {}, order: locations.map((l) => l.id) };
  const today = pinnedUkToday();
  const nights = [0, 1, 2, 3].map((n) => {
    const date = dayAfter(today, n);
    return {
      date,
      nightStart: `${date}T18:00:00`,
      nightEnd: null,
      nightEvent: n === 1 ? { kind: 'AURORA', label: 'Aurora', topicId: `AURORA:${date}` } : null,
      darkSky: block,
      aurora: n === 1 ? { ...block, cloudAssumed: true } : null,
    };
  });
  await page.route(/\/api\/nights(\?.*)?$/, (route) => route.fulfill({ json: { currentNightEndsAt: null, nights } }));
}

/** A reader who shoots both, with nothing left to ask them. */
async function serveInterests(page) {
  await page.route(/\/api\/user\/settings(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    return route.fulfill({
      response,
      json: {
        ...json, nightSkyEvents: true, darkSkyNights: true, interestsAsked: true, postcodePromptDue: false,
      },
    });
  });
}

async function openMap(page) {
  await loginAndWaitForForecast(page, 'admin');
  await serveNights(page);
  await serveInterests(page);
  await page.reload();
  await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
  await page.getByTestId('wf-heat-card').filter({ visible: true }).first().click();
  await expect(page.getByTestId('map-screen')).toBeVisible();
}

const sun = (page) => page.getByRole('radio', { name: 'Day' });
const night = (page) => page.getByRole('radio', { name: /^Night/ });

const fitsWidth = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('by keyboard alone', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Sun, Night, the arrows to the fourth night, Sun again, then Back closes the map', async ({ page }) => {
    await openMap(page);
    const pill = page.getByTestId('wf-win-pill');
    await expect(sun(page)).toBeChecked();
    const sunWindow = await pill.innerText();

    await sun(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(night(page)).toBeChecked();
    await expect(night(page)).toBeFocused();

    const next = page.getByTestId('wf-win-next');
    for (let i = 0; i < 3 && !(await next.isDisabled()); i += 1) {
      await next.focus();
      await page.keyboard.press('Enter');
    }
    await expect(next).toBeDisabled();
    await expect(next).toHaveAccessibleDescription(LAST_NIGHT);

    await night(page).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(sun(page)).toBeChecked();
    // The date moved with the nights, so Sun opens on that date rather than the window left behind.
    await expect(pill).not.toHaveText(sunWindow);

    await page.goBack();
    await expect(page.getByTestId('map-screen')).toBeHidden();
  });

  test('switching there and back on the same date returns to the same sunrise or sunset', async ({ page }) => {
    await openMap(page);
    const pill = page.getByTestId('wf-win-pill');
    const sunWindow = await pill.innerText();
    await sun(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(night(page)).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await expect(sun(page)).toBeChecked();
    await expect(pill).toHaveText(sunWindow, { useInnerText: true });
  });
});

const SIZES = [
  ['a phone', { width: 390, height: 844 }, true],
  ['a desktop', { width: 1280, height: 800 }, false],
  ['a folding phone open upright', { width: 669, height: 867 }, true],
  ['a folding phone open on its side', { width: 951, height: 585 }, true],
];

for (const colorScheme of ['light', 'dark']) {
  for (const [name, viewport, touch] of SIZES) {
    test.describe(`${name}, ${colorScheme}`, () => {
      test.use({
        viewport, colorScheme, hasTouch: touch, isMobile: touch,
      });

      test('the switch is on screen, a night draws on the dark base and nothing scrolls sideways', async ({ page }) => {
        const darkTiles = [];
        page.on('request', (req) => {
          if (req.url().includes('World_Dark_Gray_Base')) darkTiles.push(req.url());
        });
        await openMap(page);
        await expect(sun(page)).toBeChecked();
        await night(page).click();
        await expect(night(page)).toBeChecked();
        await expect(night(page)).toBeInViewport();
        await expect.poll(() => darkTiles.length).toBeGreaterThan(0);
        await expect.poll(() => fitsWidth(page)).toBe(true);
      });
    });
  }
}

test.describe('a 320px phone with large text', () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });

  test('Night fits the width with the text at 200%', async ({ page }) => {
    await openMap(page);
    await night(page).click();
    await expect(night(page)).toBeChecked();
    // Set through the CSSOM: the served CSP refuses an added style tag.
    await page.evaluate(() => {
      const sizes = [...document.querySelectorAll('*')].filter((el) => el.style)
        .map((el) => [el, Number.parseFloat(window.getComputedStyle(el).fontSize)]);
      sizes.forEach(([el, px]) => el.style.setProperty('font-size', `${px * 2}px`, 'important'));
    });
    await expect.poll(() => fitsWidth(page)).toBe(true);
    await expect(night(page)).toBeInViewport();
    await expect(sun(page)).toBeInViewport();
  });
});
