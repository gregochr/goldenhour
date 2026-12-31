import { test, expect, tokenOf, loginAndWaitForForecast } from './fixture.js';

/**
 * Your places as one line of text above This week (docs/engineering/your-places-line-plan.md), read-only: the bookmarks
 * are intercepted on `GET /api/user/settings/favourites` (as `edge-states.spec.js` does for its hint), so nothing is
 * written to the server.
 */
const FIVE = ['Craster Rocks', 'Druridge Bay', 'Bamburgh Beach', 'Coniston Old Man', 'Ingleborough'];

/** The place left without a score row, so it reads "not rated yet" (a quiet status) whatever the fixture rates. */
const UNRATED = 'Ingleborough';

/** Stubs the reader's favourites with these place ids (the shape of `api/favouritesApi.js`'s `FavouritesBody`). */
async function bookmark(page, ids) {
  await page.route(/\/api\/user\/settings\/favourites$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const json = await res.json();
    return route.fulfill({
      response: res,
      json: {
        ...json,
        places: ids.map((locationId) => ({ locationId, createdAt: '2026-12-01T00:00:00Z' })),
        areas: [],
        locationIds: ids,
        dates: [],
      },
    });
  });
}

/** Drops one place's score rows, so the strip prints "not rated yet" for it: one quiet place for certain. */
async function leaveUnrated(page, id) {
  await page.route(/\/api\/briefing\/evaluate\/scores/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    return route.fulfill({ response: res, json: Array.isArray(json) ? json.filter((row) => row.locationId !== id) : json });
  });
}

/** The ids of the five named fixture places, in order; fails clearly when the fixture does not hold one. */
async function seededIds(page) {
  const headers = { Authorization: `Bearer ${await tokenOf(page)}` };
  const locations = await (await page.request.get('/api/locations', { headers })).json();
  return FIVE.map((name) => {
    const id = locations.find((l) => l.name === name)?.id;
    expect(id, `the seeded fixture holds a place named "${name}"`).toBeDefined();
    return id;
  });
}

/** Logs in, then stubs five bookmarks (one of them unrated) from the real fixture's ids and reloads. */
async function openWithFive(page) {
  await loginAndWaitForForecast(page, 'pro');
  const ids = await seededIds(page);
  await bookmark(page, ids);
  await leaveUnrated(page, ids[FIVE.indexOf(UNRATED)]);
  await page.reload();
  await expect(page.getByTestId('your-places-chip')).toHaveCount(5);
}

test.describe('Your places line, 700px, five bookmarks', () => {
  // Landscape: a 700px window held upright is the phone layout.
  test.use({ viewport: { width: 700, height: 600 } });

  test('a wrapped line hangs under the first place, never under the label; no targets overlap', async ({ page }) => {
    test.setTimeout(60_000);
    await openWithFive(page);
    const items = await page.getByTestId('your-places-row').locator('li').evaluateAll((nodes) => nodes.map((n) => {
      const r = n.getBoundingClientRect();
      return { left: r.left, top: r.top, bottom: r.bottom, right: r.right };
    }));
    const tops = [...new Set(items.map((i) => Math.round(i.top)))];
    expect(tops.length, 'five places wrap onto at least two lines in 700px').toBeGreaterThanOrEqual(2);
    const secondLine = items.find((i) => Math.round(i.top) === tops[1]);
    expect(Math.abs(secondLine.left - items[0].left), 'the second line hangs under the first place').toBeLessThanOrEqual(1);
    const label = await page.locator('#your-places-h').evaluate((el) => el.getBoundingClientRect().left);
    expect(secondLine.left, 'and not under the label').toBeGreaterThan(label + 20);

    const rects = await page.getByTestId('your-places-chip').evaluateAll((nodes) => nodes.map((n) => {
      const r = n.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height };
    }));
    for (const r of rects) expect(r.height, 'each target is at least 24px tall').toBeGreaterThanOrEqual(24);
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        const overlap = a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
        expect(overlap, `places ${i} and ${j} do not overlap`).toBe(false);
      }
    }
  });

  test('every name has one weight, and a quiet status is ink-3 where a rated one is ink-2', async ({ page }) => {
    test.setTimeout(60_000);
    await openWithFive(page);
    // The chips are drawn before the scores land: wait for a rated one.
    await expect(page.locator('[data-testid="your-places-chip"]:not([data-quiet])').first()).toBeVisible();
    const read = await page.evaluate(() => {
      const resolve = (token) => {
        const probe = document.createElement('span');
        probe.style.color = `var(${token})`;
        document.body.append(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
      };
      const chips = [...document.querySelectorAll('[data-testid="your-places-chip"]')];
      return {
        ink2: resolve('--color-ink-2'),
        ink3: resolve('--color-ink-3'),
        places: chips.map((chip) => ({
          quiet: chip.dataset.quiet === 'true',
          weight: getComputedStyle(chip.querySelector('.wf-yp-name')).fontWeight,
          status: getComputedStyle(chip.querySelector('[data-testid="your-places-detail"]')).color,
        })),
      };
    });
    expect(read.places.some((p) => p.quiet), 'at least one place is quiet, so the ink-3 branch is exercised').toBe(true);
    expect(read.places.some((p) => !p.quiet), 'at least one place is rated, so the ink-2 branch is exercised').toBe(true);
    expect(new Set(read.places.map((p) => p.weight)).size, 'one weight for every name').toBe(1);
    for (const p of read.places) expect(p.status).toBe(p.quiet ? read.ink3 : read.ink2);
  });
});

test.describe('Your places line, 640px, a long name', () => {
  test.use({ viewport: { width: 640, height: 600 } });

  test('a long name wraps within its place and the page does not scroll sideways', async ({ page }) => {
    test.setTimeout(60_000);
    await openWithFive(page);
    // Layout only: swap the first name for a very long one (the served names are short).
    await page.locator('.wf-yp-name').first().evaluate((el) => {
      el.textContent = 'An Extraordinarily Long Place Name Beach And Dunes And Headland With A Lighthouse And More';
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(640);
    const list = page.getByTestId('your-places-row');
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth), 'the list does not overflow').toBeLessThanOrEqual(0);
  });
});

test.describe('Your places line, a group on a phone', () => {
  test.use({ viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test('places that say the same thing share one line, hanging under it, and nothing overflows at 200% text', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page, 'pro');
    const ids = await seededIds(page);
    await bookmark(page, ids);
    await page.route(/\/api\/briefing\/evaluate\/scores/, async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      return route.fulfill({ response: res, json: Array.isArray(json) ? json.filter((row) => !ids.includes(row.locationId)) : json });
    });
    await page.reload();
    await expect(page.getByTestId('your-places-chip')).toHaveCount(5);
    await expect(page.getByTestId('your-places-lead')).toHaveText('not rated yet:');
    const lead = await page.getByTestId('your-places-lead').boundingBox();
    const lefts = await page.getByTestId('your-places-chip').evaluateAll((nodes) => nodes.map((n) => {
      const r = n.getBoundingClientRect();
      return { left: r.left, top: r.top };
    }));
    const lower = lefts.filter((r) => r.top >= lead.y + lead.height - 1);
    expect(lower.length, 'five names wrap under the lead').toBeGreaterThan(0);
    for (const r of lower) expect(r.left, 'a wrapped line hangs in from the lead').toBeGreaterThan(lead.x + 6);

    // Every computed size doubled, so the literal px sizes grow too. Through the CSSOM, never `addStyleTag`: the
    // production CSP is `style-src 'self'`. All are read before any is written, or a child would scale twice.
    const chip = page.getByTestId('your-places-chip').first();
    const fontSize = () => chip.evaluate((el) => Number.parseFloat(window.getComputedStyle(el).fontSize));
    const before = await fontSize();
    await page.evaluate(() => {
      const sizes = [...document.querySelectorAll('*')].filter((el) => el.style)
        .map((el) => [el, Number.parseFloat(window.getComputedStyle(el).fontSize)]);
      sizes.forEach(([el, px]) => el.style.setProperty('font-size', `${px * 2}px`, 'important'));
    });
    expect(await fontSize(), 'the text really doubled').toBeCloseTo(before * 2, 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(320);
  });
});

/** Gives each of the five places one rating in every window: two Worth it, one Maybe, two quiet. */
async function rateFive(page, ids) {
  const ratings = new Map(ids.map((id, i) => [id, [4, 4, 3, 2, 2][i]]));
  await page.route(/\/api\/briefing\/evaluate\/scores/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    return route.fulfill({
      response: res,
      json: json.map((row) => (ratings.has(row.locationId) ? { ...row, rating: ratings.get(row.locationId) } : row)),
    });
  });
}

/** Where each entry and its separator are drawn. */
function entryBoxes() {
  const box = (el) => (el ? el.getBoundingClientRect().toJSON() : null);
  return [...document.querySelectorAll('.wf-yp-item')].map((li) => ({
    first: li.querySelector('.wf-yp-lead, .wf-yp-chip').getClientRects()[0].toJSON(),
    chip: box(li.querySelector('.wf-yp-chip')),
    sep: box(li.querySelector('.wf-yp-sep')),
    end: li.dataset.end === 'true',
  }));
}

for (const width of [320, 390]) {
  test.describe(`Your places, grouped, ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test('every group and single starts its own line, and no line starts with a separator', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      const ids = await seededIds(page);
      await bookmark(page, ids);
      await rateFive(page, ids);
      await page.reload();
      await expect(page.getByTestId('your-places-lead')).toHaveCount(2);

      const entries = await page.evaluate(entryBoxes);
      const starts = entries.filter((_, i) => i === 0 || entries[i - 1].end);
      expect(starts, 'a group, a single and a group').toHaveLength(3);
      starts.forEach((entry, i) => {
        expect(Math.abs(entry.first.left - starts[0].first.left), `start ${i} is at the left edge`).toBeLessThanOrEqual(1);
        if (i > 0) expect(entry.first.top, `start ${i} is on a lower line`).toBeGreaterThan(starts[i - 1].first.top + 8);
      });
      const separators = entries.filter((entry) => entry.sep);
      expect(separators.length).toBeGreaterThan(0);
      for (const { chip, sep } of separators) {
        const middle = (sep.top + sep.bottom) / 2;
        expect(middle > chip.top && middle < chip.bottom, 'the separator shares its name\'s line').toBe(true);
        expect(sep.left, 'and follows it').toBeGreaterThanOrEqual(chip.right - 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  });
}
