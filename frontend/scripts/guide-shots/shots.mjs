import { hotTopics, WINDOWS, monday30Tide } from './mock-topics.mjs';
// One function per screenshot. Each opens its own signed-in page (session.mjs), shapes the screen, and calls save().
// Sizes are the originals' pixel sizes (CSS px x 2), so the pages' width/height attributes still hold.

/** A signed-in page with a home postcode, light, bookmarks and (optionally) illustrative briefing content. */
async function std(ctx, { now = null, w = 840, h = 900, hint = false, briefing = {}, favDates = [], extra = {}, extraReplace = {} } = {}) {
  const { M } = ctx;
  const { page } = await ctx.openSession(ctx.browser, {
    width: w, height: h, now: now || M.NOW,
    patch: {
      '/user/settings': (s) => M.settingsWithHome(s, { hint }),
      '/briefing': (b) => M.patchBriefing(b, briefing),
      '/briefing/evaluate/scores': (rows) => rows.map((r) => (briefing.summaries?.[r.locationName] ? { ...r, summary: briefing.summaries[r.locationName] } : r)),
      ...extra,
    },
    replace: {
      '/user/settings/favourites': () => M.favourites({ dates: favDates }),
      '/user/settings/light': () => M.light(),
      ...extraReplace,
    },
  });
  await page.waitForSelector('[data-testid="window-first-masthead"]', { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.waitForTimeout(2500);
  return page;
}

/** A bounding box in PAGE coordinates (viewport box plus scroll), so a clip can sit below the fold. */
async function pageBox(loc) {
  const b = await loc.boundingBox();
  const sy = await loc.page().evaluate(() => window.scrollY);
  return { ...b, y: b.y + sy };
}
const box = (page, testid, nth = 0) => pageBox(page.getByTestId(testid).nth(nth));

/** The clock for shots that say "Tonight": late morning on the 29th, so today's sunset is still to come. */
const DAYTIME = '2026-11-29T11:00:00Z';

export const SHOTS = {
  async 'this-week-top'(ctx) {
    const page = await std(ctx);
    const m = await box(page, 'window-first-masthead');
    await ctx.save(page, 'this-week-top', { x: 0, y: m.y - 10, width: 840, height: 214 });
  },
  async menu(ctx) {
    const page = await std(ctx);
    await page.getByTestId('masthead-menu-button').click();
    await page.waitForTimeout(500);
    const b = await box(page, 'masthead-menu-button');
    await ctx.save(page, 'menu', { x: b.x + b.width + 20 - 400, y: 51, width: 400, height: 260 });
  },
  async 'your-places-row'(ctx) {
    const page = await std(ctx, { w: 960 });
    const t = await pageBox(page.getByText('Your places', { exact: false }).first());
    // 960 wide so all three chips fit; scaled to the original's 1600 x 208.
    await ctx.save(page, 'your-places-row', { x: 0, y: t.y - 16, width: 960, height: 124.8 }, { size: [1600, 208] });
  },
  async 'further-ahead-filters'(ctx) {
    const page = await std(ctx, { w: 800 });
    const t = await box(page, 'coming-up-toggle-all');
    await ctx.save(page, 'further-ahead-filters', { x: 0, y: t.y - 14, width: 800, height: 92 });
  },
  async 'further-ahead-list'(ctx) {
    const page = await std(ctx, { w: 800 });
    const t = await pageBox(page.getByText('Spring tide run').first());
    await ctx.save(page, 'further-ahead-list', { x: 0, y: t.y - 22, width: 600, height: 412 });
  },

  async 'this-week-phone'(ctx) {
    const page = await std(ctx, { w: 390, h: 844 });
    await ctx.save(page, 'this-week-phone', { x: 0, y: 0, width: 390, height: 844 });
  },
  async 'map-phone'(ctx) {
    const page = await std(ctx, { w: 390, h: 844 });
    await openCard(page, 'Tomorrow sunset');
    await page.waitForTimeout(9000);
    await ctx.save(page, 'map-phone', { x: 0, y: 0, width: 390, height: 844 });
  },

  async 'this-week-days'(ctx) {
    const page = await std(ctx, { w: 800, briefing: topicBriefing(), favDates: ['king-tide:2026-11-29'], extra: { '/almanac': addTopicEntries } });
    const t = await pageBox(page.getByText('This week', { exact: true }).first());
    await ctx.save(page, 'this-week-days', { x: 0, y: t.y - 14, width: 800, height: 385 });
  },
  async 'map-hot-topics'(ctx) {
    const page = await std(ctx, { now: DAYTIME, w: 1000, h: 615, briefing: topicBriefing(), extra: { '/almanac': addTopicEntries } });
    await openCard(page, /(Tonight|Today) sunset/);
    await page.waitForTimeout(3500);
    await page.getByTestId('wf-topic-strip-toggle').first().click();
    await page.waitForTimeout(1200);
    const g = await page.getByTestId('wf-topic-strip').boundingBox();
    await ctx.save(page, 'map-hot-topics', { x: g.x - 6, y: g.y - 6, width: g.width + 12, height: g.height + 12 });
  },
  async 'open-map'(ctx) {
    const page = await std(ctx, { now: DAYTIME, w: 1600, h: 900, briefing: topicBriefing(), extra: { '/almanac': addTopicEntries } });
    await openCard(page, /(Tonight|Today) sunset/);
    await page.waitForTimeout(3500);
    // A 1600-wide window, so the header is one row; written at the original's 1600 x 376.
    await ctx.save(page, 'open-map', { x: 0, y: 0, width: 1600, height: 376 }, { size: [1600, 376] });
  },
  async 'map-window'(ctx) {
    // 700 wide: the header's window control sits on one row with the topic chips below it, as the figure frames them.
    const page = await std(ctx, { now: DAYTIME, w: 1000, h: 615, briefing: topicBriefing(), extra: { '/almanac': addTopicEntries } });
    await openCard(page, /(Tonight|Today) sunset/);
    await page.waitForTimeout(3500);
    await page.setViewportSize({ width: 700, height: 615 });
    await page.waitForTimeout(1500);
    const slot = page.getByTestId('map-screen-window-slot');
    const centre = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
    const prev = await centre(page.getByTestId('wf-win-prev'));
    const next = await centre(page.getByTestId('wf-win-next'));
    const pill = await page.getByTestId('wf-win-pill').boundingBox();
    const kind = await centre(slot.getByText('Sunset', { exact: true }).first());
    const when = await centre(slot.getByText(/^(Tonight|Today)$/).first());
    const bb = await page.getByTestId('wf-win-pick-words').boundingBox();
    const best = { x: bb.x + 4, y: bb.y + 1 };
    const region = await centre(page.getByTestId('wf-win-verdict-region'));
    const chip = await page.getByTestId('wf-topics').getByText('Supermoon', { exact: true }).first().boundingBox();
    const clip = { x: prev.b.x - 14, y: prev.b.y - 4, width: 560, height: chip.y + chip.height + 14 - (prev.b.y - 4) };
    const pct = (p) => [((p.x - clip.x) / clip.width) * 100, ((p.y - clip.y) / clip.height) * 100];
    // Verdict word and the menu arrow share the pill's right end; the region name sits under the word.
    const verdict = { x: region.x, y: region.y - 12 };
    const menu = { x: pill.x + pill.width - 14, y: region.y };
    const chipC = { x: chip.x + 14, y: chip.y + chip.height / 2 };
    const pins = [prev, kind, when, best, verdict, region, menu, next, chipC].map(pct);
    console.log(`map-window crop ${clip.width}x${Math.round(clip.height)} css`);
    console.log(pins.map(([x, y], i) => `${i + 1}: xy-${x.toFixed(1).replace('.', '_')}-${y.toFixed(1).replace('.', '_')}`).join('\n'));
    await ctx.save(page, 'map-window', clip);
  },
  async 'shot-ahead'(ctx) {
    // The home page's Further ahead picture: the section from its heading, cut at the original's 1080 x 980.
    const page = await std(ctx, { w: 800, h: 900 });
    const h = await pageBox(page.getByText('dates known in advance').first());
    await ctx.save(page, 'shot-ahead', { x: 0, y: h.y - 22, width: 800, height: 726 },
      { file: 'shot-ahead.webp', size: [1080, 980] });
  },
  async 'map-tide'(ctx) {
    const page = await std(ctx, { w: 1000, h: 615, briefing: { windows: { '2026-11-30:SUNSET': { tide: monday30Tide() } } } });
    await openCard(page, 'Tomorrow sunset');
    await page.waitForTimeout(3500);
    await page.getByTestId('wf-tide-strip-toggle').first().click();
    await page.waitForTimeout(1200);
    const g = await page.getByTestId('wf-tide-strip').boundingBox();
    await ctx.save(page, 'map-tide', { x: g.x - 6, y: g.y - 6, width: g.width + 12, height: g.height + 12 });
  },
  async 'further-ahead-tide'(ctx) {
    const page = await std(ctx, { w: 880, h: 900, extra: { '/almanac': bigTideRun } });
    const r = await box(page, 'coming-up-rail');
    const end = await pageBox(page.getByText('no forecast for these days yet').first());
    const height = Math.ceil(end.y + end.height + 14 - (r.y - 7.5));
    await ctx.save(page, 'further-ahead-tide', { x: r.x - 2, y: r.y - 7.5, width: 800, height });
  },
  async 'this-week-warning'(ctx) {
    const page = await std(ctx, { w: 800, h: 900 });
    const t = await pageBox(page.getByText('Mon', { exact: true }).first());
    await ctx.save(page, 'this-week-warning', { x: 0, y: t.y - 20, width: 800, height: 595.5 }, { size: [1600, 1191] });
  },
  async 'warn-map-chips'(ctx) {
    const page = await std(ctx, { w: 800, h: 571 });
    await openCard(page, 'Tomorrow sunset');
    await page.waitForTimeout(3500);
    await ctx.save(page, 'warn-map-chips', { x: 0, y: 0, width: 800, height: 308 });
  },
  async 'warn-map-open'(ctx) {
    const page = await std(ctx, { w: 800, h: 571 });
    await openCard(page, 'Tomorrow sunset');
    await page.waitForTimeout(3500);
    await page.getByTestId('map-warning-row').first().click();
    await page.waitForTimeout(1000);
    await ctx.save(page, 'warn-map-open', { x: 0, y: 0, width: 800, height: 571 });
  },
  async 'warn-callout'(ctx) {
    const page = await std(ctx, { w: 1564, h: 864, briefing: { summaries: ctx.M.SUMMARIES } });
    await openCard(page, 'Tomorrow sunset');
    await page.waitForTimeout(3000);
    await page.getByTestId('map-label-chip').filter({ hasText: 'Coniston Old Man' }).first().click({ force: true });
    await page.waitForTimeout(2500);
    await ctx.save(page, 'warn-callout', { x: 1161, y: 92, width: 384, height: 319.5 }, { size: [768, 639] });
  },
  async 'quiet-days'(ctx) {
    const page = await std(ctx, { w: 390, h: 844, hint: true, briefing: { ...topicBriefing(), quietDays: ['2026-11-29'] },
      extra: { '/almanac': addTopicEntries },
      extraReplace: { '/user/settings/favourites': () => ({ places: [], areas: [], locationIds: [], dates: [] }) } });
    const t = await pageBox(page.getByText('This week', { exact: true }).first());
    const f = await pageBox(page.getByText('Today 29').first());
    await ctx.save(page, 'quiet-days', { x: 0, y: t.y - 14, width: 390, height: 139 });
  },
  async 'aurora-strip'(ctx) {
    const page = await std(ctx, { w: 800, extraReplace: {
      '/aurora/status': () => ctx.M.auroraStatus(),
      '/aurora/locations': () => ctx.M.auroraLocations(),
    } });
    await page.waitForTimeout(1500);
    const b = await box(page, 'aurora-banner');
    await ctx.save(page, 'aurora-strip', { x: 0, y: b.y - 8, width: 800, height: b.height + 16 });
  },
  async 'map-sunset'(ctx) {
    const page = await std(ctx, { w: 1000, h: 615 });
    await openCard(page, 'Wednesday sunrise');
    await page.waitForTimeout(3500);
    await ctx.save(page, 'map-sunset', { x: 0, y: 0, width: 1000, height: 615 });
  },
  async 'ask-on-map'(ctx) {
    const page = await std(ctx, { w: 1280, h: 786 });
    await openCard(page, 'Wednesday sunrise');
    await page.waitForTimeout(2500);
    await page.locator('[data-testid="ask-field"]:visible').last().click();
    await page.waitForTimeout(1500);
    await page.keyboard.type('Sunrise or sunset tomorrow?');
    await page.waitForTimeout(800);
    await ctx.save(page, 'ask-on-map', { x: 0, y: 0, width: 1280, height: 786 }, { size: [1600, 982] });
  },
  async 'map-place-panel'(ctx) {
    const page = await std(ctx, { w: 1564, h: 864, briefing: { summaries: ctx.M.SUMMARIES } });
    await openCard(page, 'Wednesday sunrise');
    await page.waitForTimeout(3000);
    await page.getByTestId('map-label-chip').filter({ hasText: 'Craster Rocks' }).first().click({ force: true });
    await page.waitForTimeout(2500);
    await ctx.save(page, 'map-place-panel', { x: 0, y: 0, width: 1564, height: 864 });
  },
};

/** The briefing with the illustrative king tide and supermoon, and high water on today's sunset. */
function topicBriefing() {
  return { hotTopics: hotTopics(), windows: WINDOWS };
}

/** The served almanac with this week's king tide and supermoon entries added (a copy of the spring-tide entry's shape). */
function addTopicEntries(a) {
  const tpl = a.entries.find((e) => e.type === 'spring-tide');
  const king = {
    ...tpl, type: 'king-tide', title: 'King tide run', id: 'king-tide:2026-11-29:2026-11-30', startDate: '2026-11-29',
    endDate: '2026-11-30', metric: '4.4 m', superlative: null, family: 'coastal',
    action: { label: 'Show coastal spots for 29 Nov →', kind: 'coastal-spots', date: '2026-11-29' },
    dayRanges: [{ date: '2026-11-29', rangeMetres: 4.4, peak: true }, { date: '2026-11-30', rangeMetres: 4.3, peak: false }],
  };
  const moon = {
    ...tpl, type: 'supermoon', title: 'Supermoon', id: 'supermoon:2026-11-29:2026-11-29', startDate: '2026-11-29',
    endDate: '2026-11-29', metric: null, family: 'sun-moon', dayRanges: undefined, tide: null,
    action: { label: 'See the plan for 29 Nov →', kind: 'plan', date: '2026-11-29' },
  };
  a.entries = [king, moon, ...a.entries];
  return a;
}

/** The first almanac entry becomes a five-day spring tide run (Mon 7 - Fri 11 Dec, peak Wed 9) with every field filled. */
function bigTideRun(a) {
  const tpl = a.entries.find((e) => e.type === 'spring-tide');
  const nbsp = ' ';
  const run = {
    ...tpl, id: 'spring-tide:2026-12-07:2026-12-11', startDate: '2026-12-07', endDate: '2026-12-11',
    superlative: 'Biggest until 22 Jan', metric: '4.1 m', rangeAverageMetres: 3.5,
    tide: { range: 4.1, delta: 0.6, phase: 'HW' },
    aside: 'The other 4 runs in this window ranged 4.0–5.4 m.',
    facts: [
      { segments: [{ text: 'range ', tone: 'base' }, { text: '4.1 m', tone: 'strong' }, { text: " at St. Mary's Lighthouse", tone: 'base' }] },
      { segments: [{ text: `sunrise${nbsp}· no high water within an hour${nbsp}· nearest HW${nbsp}03:57, 3h32${nbsp}before${nbsp}· Fri${nbsp}11`, tone: 'base' }] },
      { segments: [{ text: `sunset${nbsp}· `, tone: 'base' }, { text: `HW${nbsp}16:13, at sunset`, tone: 'accent' }, { text: `${nbsp}· Fri${nbsp}11`, tone: 'base' }] },
    ],
    action: { label: 'Show coastal spots for 9 Dec →', kind: 'coastal-spots', date: '2026-12-09' },
    dayRanges: [
      { date: '2026-12-07', rangeMetres: 3.8, peak: false, rangePercentile: 43 },
      { date: '2026-12-08', rangeMetres: 4.0, peak: false, rangePercentile: 35 },
      { date: '2026-12-09', rangeMetres: 4.1, peak: true, rangePercentile: 33 },
      { date: '2026-12-10', rangeMetres: 4.0, peak: false, rangePercentile: 35 },
      { date: '2026-12-11', rangeMetres: 3.8, peak: false, rangePercentile: 43 },
    ],
  };
  a.entries = a.entries.map((e) => (e === tpl ? run : e));
  return a;
}

/** Opens a heat card's map by its accessible name (the card's own button is under a canvas, so it is dispatched). */
async function openCard(page, label) {
  await page.getByTestId('wf-heat-card-button').filter({ hasText: label instanceof RegExp ? new RegExp(`Open ${label.source}`, "i") : `Open ${label}` }).first().dispatchEvent('click');
}
