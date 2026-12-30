import {
  test, expect, loginAndWaitForForecast, openMenu, apiGet,
} from './fixture.js';
import { withHome, goAway, chooseRegion } from './origin-helpers.js';
import { pinnedNow, pinnedUkToday } from './pinned-clock.js';
import { PLACE, servePlans } from './plan-helpers.js';

/**
 * The main screen (This week and Further ahead) on a 320px phone with text at 200% (WCAG 1.4.4 and 1.4.10): it must not
 * scroll sideways, and nothing may be cut to get there; a card's verdict and count are not clipped, a Further ahead
 * figure is not drawn over its name, and the admin's health panel is on the screen. jsdom has no layout, so only a
 * browser can tell.
 *
 * <p>Text is enlarged two ways, because they reach different sizes: the `--fs-*` type tokens alone, and every element's
 * computed font size (which also reaches the literal px sizes). Both are set through the CSSOM, never `addStyleTag`:
 * the served CSP is `style-src 'self'`. Each proves it took effect before anything is measured.
 */

const WIDTH = 320;
const HEIGHT = 700;
const LONG = "St Mary's Lighthouse, Whitley Bay";

test.use({ viewport: { width: WIDTH, height: HEIGHT } });

/** Scales every `--fs-*` token the stylesheets declare on the root, so a token added later is enlarged too. */
function scaleTokens(factor) {
  const names = new Set();
  const collect = (rules) => [...rules].forEach((rule) => {
    if (rule.selectorText?.includes(':root')) {
      [...rule.style].filter((name) => name.startsWith('--fs-')).forEach((name) => names.add(name));
    }
    if (rule.cssRules) collect(rule.cssRules);
  });
  [...document.styleSheets].forEach((sheet) => collect(sheet.cssRules));
  const root = document.documentElement;
  const sizes = [...names].map((name) => [name, Number.parseFloat(window.getComputedStyle(root).getPropertyValue(name))]);
  sizes.forEach(([name, px]) => root.style.setProperty(name, `${px * factor}px`, 'important'));
}

/** Scales every element's computed font size. All are read before any is written, or a child would scale twice. */
function scaleElements(factor) {
  const sizes = [...document.querySelectorAll('*')]
    .filter((el) => el.style)
    .map((el) => [el, Number.parseFloat(window.getComputedStyle(el).fontSize)]);
  sizes.forEach(([el, px]) => el.style.setProperty('font-size', `${px * factor}px`, 'important'));
}

const MODES = [['the type tokens', scaleTokens], ['every font size', scaleElements]];

const fontSizeOf = (locator) => locator.evaluate((el) => Number.parseFloat(window.getComputedStyle(el).fontSize));

/**
 * Whether the page fits its own width; if not, the elements that end past it, by name (those inside a sideways scroller
 * or clip of their own cannot widen the page, so they are left out).
 */
function sidewaysScroll(width) {
  if (document.documentElement.scrollWidth <= width) return [];
  const contained = (el) => {
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      if (window.getComputedStyle(up).overflowX !== 'visible') return true;
    }
    return false;
  };
  const past = [...document.querySelectorAll('body *')]
    .filter((el) => !contained(el))
    .map((el) => [el, el.getBoundingClientRect()])
    .filter(([, box]) => box.width > 0 && box.right > width + 0.5)
    .map(([el, box]) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ends at ${Math.round(box.right)}`);
  return [`the page is ${document.documentElement.scrollWidth}px wide`, ...past.slice(0, 30)];
}

/** The sky words that end past their own card, and how many were measured (none would pass for nothing). */
function skyWords() {
  const words = [...document.querySelectorAll('[data-testid="wf-heat-sky-word"]')].filter((el) => el.offsetParent !== null);
  const outside = words.filter((word) => {
    const card = word.closest('[data-testid="wf-heat-card"]');
    return word.getBoundingClientRect().right > card.getBoundingClientRect().right + 0.5;
  });
  return { measured: words.length > 0, outside: outside.map((word) => word.textContent) };
}

/**
 * The card value rows' text that a clipping box of the card cuts, sideways or out of the row's one line: the words and
 * counts a reader cannot see. Text hidden by `display` has no boxes and is not text on the card.
 */
function cutValues() {
  const out = [];
  for (const span of document.querySelectorAll('.wf-hc-pv span')) {
    if (!span.getClientRects().length) continue;
    const range = document.createRange();
    range.selectNodeContents(span);
    for (const text of range.getClientRects()) {
      for (let up = span; up && !up.classList.contains('wf-hc'); up = up.parentElement) {
        const style = window.getComputedStyle(up);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const box = up.getBoundingClientRect();
        if (text.left < box.left - 0.5 || text.right > box.right + 0.5 || text.bottom > box.bottom + 1) {
          out.push(span.textContent);
        }
      }
    }
  }
  return [...new Set(out)];
}

/** The Further ahead rows where the figure's text is drawn over the name's or the date's. */
function figuresOverText() {
  const rects = (el) => {
    if (!el) return [];
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()];
  };
  const crosses = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5
    && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  return [...document.querySelectorAll('[data-testid="coming-up-row"]')].flatMap((row) => {
    const figure = rects(row.querySelector('.wf-cu-metric'));
    const others = ['.wf-cu-nm', '.wf-cu-date'].flatMap((name) => rects(row.querySelector(name)));
    return figure.some((a) => others.some((b) => crosses(a, b))) ? [row.textContent] : [];
  });
}

/** Soft, so one failing run reports both enlargements and both faults. */
const soft = expect.configure({ soft: true });

/** A disclosure's popover, when one is open, lies wholly inside the screen: nothing when it does, else its edges. */
function popoverOutside(width) {
  return [...document.querySelectorAll('[data-testid="masthead-light-popover"], .wf-lens-disc-pop')]
    .map((el) => el.getBoundingClientRect())
    .filter((box) => box.left < 0 || box.right > width + 0.5)
    .map((box) => `the popover runs from ${Math.round(box.left)} to ${Math.round(box.right)}`);
}

async function expectInside(page, label, width) {
  await soft.poll(() => page.evaluate(sidewaysScroll, width), { message: `${label}: no sideways scroll` }).toEqual([]);
  await soft.poll(() => page.evaluate(popoverOutside, width), { message: `${label}: the popover is on screen` }).toEqual([]);
}

/**
 * Each enlargement on a freshly loaded page, measured before and after: `prepare` brings the reader to the state to be
 * measured. `popover` is the test id of one `prepare` opened: it must still be open after enlarging, or its edges would
 * pass for nothing.
 */
async function expectFits(page, prepare, { factor = 2, width = WIDTH, popover = null } = {}) {
  await page.setViewportSize({ width, height: HEIGHT });
  for (const [mode, enlarge] of MODES) {
    const label = `${mode} at ${factor * 100}% and ${width}px`;
    await test.step(label, async () => {
      await page.reload();
      await prepare();
      await expectInside(page, `${label}, before enlarging`, width);
      const heading = page.getByRole('heading', { level: 2, name: 'This week' });
      const normal = await fontSizeOf(heading);
      await page.evaluate(enlarge, factor);
      await expect.poll(() => fontSizeOf(heading), { message: `${label}: the text grew` }).toBe(normal * factor);
      if (popover) await soft(page.getByTestId(popover), `${label}: the popover is still open`).toBeVisible();
      await expectInside(page, label, width);
      await soft.poll(() => page.evaluate(skyWords), { message: `${label}: the sky word stays in its card` })
        .toEqual({ measured: true, outside: [] });
      await soft.poll(() => page.evaluate(cutValues), { message: `${label}: no verdict or count is cut` }).toEqual([]);
      await soft.poll(() => page.evaluate(figuresOverText), { message: `${label}: no figure over a name` }).toEqual([]);
    });
  }
}

/** The screen as loaded: cards, their sky row and the Further ahead feed are all on it. */
async function settled(page) {
  await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
  await expect(page.getByTestId('wf-heat-sky-word').first()).toBeVisible();
  await expect(page.getByTestId('coming-up-row').first()).toBeVisible();
}

test('admin, with the postcode prompt in the masthead: fits at 125%, 150% and 200% text', async ({ page }) => {
  test.setTimeout(150_000);
  await loginAndWaitForForecast(page, 'admin');
  const prepare = async () => {
    await settled(page);
    await expect(page.getByTestId('masthead-set-postcode')).toBeVisible();
    await expect(page.getByTestId('health-dot')).toBeVisible();
  };
  await expectFits(page, prepare);
  for (const width of [WIDTH, 360]) {
    for (const factor of [1.25, 1.5]) await expectFits(page, prepare, { factor, width });
  }
});

test('Pro, at home, with the light popover open and with a saved plan: fits at 200% text', async ({ page }) => {
  test.setTimeout(90_000);
  await withHome(page);
  await loginAndWaitForForecast(page, 'pro');
  const prepare = async () => {
    await settled(page);
    await expect(page.getByTestId('masthead-light-button')).toContainText('07:54');
  };
  await expectFits(page, prepare);
  await expectFits(page, async () => {
    await prepare();
    await page.getByTestId('masthead-light-button').click();
    await expect(page.getByTestId('masthead-light-popover')).toBeVisible();
  }, { popover: 'masthead-light-popover' });
  // A plan for tomorrow's sunrise puts its strip above Your places.
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' })
    .format(new Date(pinnedNow().getTime() + 24 * 3_600_000));
  const locations = await (await apiGet(page, '/api/locations')).json();
  const { id } = locations.find((location) => location.name === PLACE);
  await servePlans(page, {
    plans: [{
      date, type: 'SUNRISE', locationIds: [id], openedAt: null, outcomeDoneAt: null,
    }],
  });
  await expectFits(page, async () => {
    await prepare();
    await expect(page.getByTestId('trip-plan-strip')).toBeVisible();
    await expect(page.getByTestId('trip-plan-strip')).toContainText('Opens by itself from about');
  });
});

test('admin, planning from a place with a long name, with and without its light times: fits at 200% text', async ({ page }) => {
  test.setTimeout(90_000);
  await withHome(page);
  await goAway(page, LONG);
  await loginAndWaitForForecast(page, 'admin');
  // The origin does not outlive a reload, so it is chosen again each time.
  const prepare = async () => {
    await settled(page);
    await chooseRegion(page, 'Lake District');
    await expect(page.getByTestId('window-first-lens')).toContainText(LONG);
  };
  await expectFits(page, async () => {
    await prepare();
    await expect(page.getByTestId('masthead-light-button')).toContainText(LONG);
  });
  const driveOpen = async () => {
    await prepare();
    await openDrive(page);
  };
  await expectFits(page, driveOpen, { popover: DRIVE_POP });
  await expectFits(page, driveOpen, { popover: DRIVE_POP, factor: 1.25, width: 390 });
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  // The away light never answers (a later route wins), so the masthead names the place alone.
  await page.route(/\/api\/user\/settings\/light\?origin=/, () => {});
  await expectFits(page, async () => {
    await prepare();
    await expect(page.getByTestId('masthead-today-phone-name')).toContainText(LONG);
  });
});

const DRIVE_POP = 'window-first-lens-tiers-pop';

async function openDrive(page) {
  await page.getByTestId('window-first-lens-tiers-trigger').click();
  await expect(page.getByTestId(DRIVE_POP)).toBeVisible();
}

/** Two Further ahead rows that carry the sub-region door (one tides, one dark sky), whatever today's calendar holds. */
async function mockAlmanac(page) {
  const today = pinnedUkToday();
  const start = new Date(Date.parse(`${today}T12:00:00Z`) + 10 * 86_400_000).toISOString().slice(0, 10);
  const entries = [
    ['coastal', 'spring-tide', 'coastal-spots'], ['night-sky', 'meteor', 'dark-sky-spots'],
  ].map(([family, type, kind]) => ({
    id: `${family}:${start}:${start}`,
    type,
    startDate: start,
    endDate: start,
    kind: 'ALMANAC',
    family,
    title: `Fixture ${family}`,
    superlative: null,
    metric: '5.2 m',
    prose: `Prose for ${family}.`,
    facts: [{ segments: [{ text: 'fact', tone: 'base' }, { text: 'one', tone: 'strong' }] }],
    threshold: null,
    action: { label: 'Show spots →', kind, date: start },
  }));
  await page.route('**/api/almanac*', (route) => route.fulfill({
    json: {
      builtFor: today, entries, counts: { fixed: 2, forecast: 0, byFamily: {} }, bands: { list: 2, announce: 0, interrupt: 0 }, conditions: [],
    },
  }));
}

test('Lite, with every Further ahead row opened, and Drive open when away: fits at 200% text', async ({ page }) => {
  test.setTimeout(90_000);
  await mockAlmanac(page);
  await loginAndWaitForForecast(page, 'lite');
  await expectFits(page, async () => {
    await settled(page);
    const rows = page.getByTestId('coming-up-row');
    await expect(rows).toHaveCount(2);
    // Which rows are open outlives a reload, so only a closed one is pressed.
    for (const row of await rows.all()) {
      if (await row.getAttribute('aria-expanded') !== 'true') await row.click();
      await expect(row).toHaveAttribute('aria-expanded', 'true');
    }
    // What made this state too wide is on the page: the sub-regions button, the locked watch button and the map key.
    await expect(page.getByTestId('coming-up-subregion-action').first()).toBeVisible();
    await expect(page.getByTestId('coming-up-watch-toggle-locked').first()).toBeVisible();
    await expect(page.getByTestId('wf-heat-key-outside')).toBeVisible();
  });
  // Planning away, even from a short name, puts the Lite reader's wider Drive popover furthest along the row.
  await goAway(page, 'Keswick');
  await expectFits(page, async () => {
    await settled(page);
    await chooseRegion(page, 'Lake District');
    await expect(page.getByTestId('window-first-lens')).toContainText('Keswick');
    await openDrive(page);
  }, { popover: DRIVE_POP });
});

test('at normal text the masthead is one line, and the menu and Drive catchers still cover the screen', async ({ page }) => {
  await loginAndWaitForForecast(page, 'admin');
  await settled(page);
  expect((await page.getByTestId('window-first-mast-row').boundingBox()).height).toBe(51);

  // The masthead and the lens are size containers; a press far from each must still land on its fixed catcher.
  const popovers = [
    ['masthead-menu', () => openMenu(page), 'masthead-menu-catcher'],
    ['window-first-lens-tiers-trigger', () => page.getByTestId('window-first-lens-tiers-trigger').click(), 'wf-lens-disc-catcher'],
  ];
  for (const [name, open, catcher] of popovers) {
    await open();
    const cover = name === 'masthead-menu' ? page.getByTestId(catcher) : page.locator(`.${catcher}`);
    expect(await cover.boundingBox(), `${name}: the catcher covers the screen`)
      .toEqual({ x: 0, y: 0, width: WIDTH, height: HEIGHT });
    await page.mouse.click(10, HEIGHT - 10);
    await expect(cover).toHaveCount(0);
  }
  await expect(page.getByTestId('masthead-menu')).toHaveCount(0);
  await expect(page.getByTestId('window-first-lens-tiers-trigger')).toHaveAttribute('aria-expanded', 'false');
});

/** Meteor showers with the longest names and figures: a two-digit and three-digit hourly rate, over one night and four. */
async function mockShowers(page) {
  const today = pinnedUkToday();
  const day = (offset) => new Date(Date.parse(`${today}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
  const entries = [['Quadrantids', '~80/hr', 10], ['S. Delta Aquariids', '~150/hr', 13]].map(([title, metric, end]) => ({
    id: `night-sky:${title}`,
    type: 'meteor',
    startDate: day(10),
    endDate: day(end),
    kind: 'ALMANAC',
    family: 'night-sky',
    title,
    superlative: null,
    metric,
    prose: 'Prose.',
    facts: [],
    threshold: null,
    action: null,
  }));
  await page.route('**/api/almanac*', (route) => route.fulfill({
    json: {
      builtFor: today, entries, counts: { fixed: 2, forecast: 0, byFamily: {} }, bands: { list: 2, announce: 0, interrupt: 0 }, conditions: [],
    },
  }));
}

/** Writes a verdict word, and a count or note where it takes one, into every card's value row. */
function writeValues([word, count]) {
  for (const row of document.querySelectorAll('[data-testid="wf-heat-card"] .wf-hc-pv')) {
    row.querySelector('.wf-hc-vd').firstChild.textContent = word;
    const counted = row.querySelector('.wf-hc-count');
    if (!counted) continue;
    counted.style.display = count ? '' : 'none';
    if (count) counted.querySelector('.wf-hc-count-short').textContent = count;
  }
}

const LONGEST = [['Worth it', '188/204'], ['Maybe', null], ['Poor', null], ['Too few', null], ['Not scored', null]];

test('a meteor rate and every card word at its longest: nothing cut or drawn over at 200% text', async ({ page }) => {
  test.setTimeout(90_000);
  await mockShowers(page);
  await loginAndWaitForForecast(page, 'admin');
  for (const width of [WIDTH, 390]) {
    await expectFits(page, () => settled(page), { width });
    // The page is still enlarged (every font size, the last of the modes).
    for (const [word, count] of LONGEST) {
      await page.evaluate(writeValues, [word, count]);
      await soft.poll(() => page.evaluate(cutValues), { message: `${width}px: "${word}" is whole` }).toEqual([]);
    }
  }
});

test('admin: the health panel is on the screen, and reads to its end, at 200% text', async ({ page }) => {
  test.setTimeout(90_000);
  await loginAndWaitForForecast(page, 'admin');
  const panel = page.getByTestId('health-panel');
  for (const width of [WIDTH, 390]) {
    await page.setViewportSize({ width, height: HEIGHT });
    for (const [mode, enlarge] of MODES) {
      const label = `${mode} at ${width}px`;
      await test.step(label, async () => {
        await page.reload();
        await settled(page);
        await page.getByTestId('health-dot').click();
        await expect(panel).toBeVisible();
        const normal = await fontSizeOf(panel);
        await page.evaluate(enlarge, 2);
        await expect.poll(() => fontSizeOf(panel), { message: `${label}: the text grew` }).toBe(normal * 2);
        // A real text-size change is in place before the panel opens; here it is told to place itself again.
        await page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await soft.poll(() => panel.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return box.left >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
        }), { message: `${label}: the panel is on the screen` }).toBe(true);
        await soft.poll(() => panel.evaluate((el) => el.scrollWidth - el.clientWidth), {
          message: `${label}: nothing is wider than the panel`,
        }).toBeLessThanOrEqual(0);
        const last = page.getByTestId('health-checked-at');
        await last.scrollIntoViewIfNeeded();
        await soft(last, `${label}: the last line can be reached`).toBeInViewport({ ratio: 1 });
      });
    }
  }
});
