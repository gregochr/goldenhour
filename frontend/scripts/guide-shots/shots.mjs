import { hotTopics, WINDOWS, tomorrowTide } from './mock-topics.mjs';
// One function per screenshot. Each opens its own signed-in page (session.mjs), shapes the screen, and calls save().
// Sizes are the originals' pixel sizes (CSS px x 2), so the pages' width/height attributes still hold.

/** A signed-in page with a home postcode, light, bookmarks and (optionally) illustrative briefing content. */
async function std(ctx, { scale = 2, now = null, w = 840, h = 900, hint = false, briefing = {}, favDates = [], extra = {}, extraReplace = {} } = {}) {
  const { M } = ctx;
  const { page } = await ctx.openSession(ctx.browser, {
    width: w, height: h, scale, now: now || M.NOW,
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

/**
 * What a heat card's button calls day `n`'s window (day 0 = the backend's first served day, which the browser clock is set to).
 * The card words it as the app does: "Today"/"Tonight", "Tomorrow", then the weekday's name. A card is therefore the same window
 * whatever day the shot is taken, which a fixed "Wednesday sunrise" was not.
 */
function cardLabel(M, n, kind) {
  if (n === 0) return kind === 'sunset' ? /(Tonight|Today) sunset/ : 'Today sunrise';
  return `${n === 1 ? 'Tomorrow' : M.dayWeekday(n)} ${kind}`;
}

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
    const chips = await box(page, 'coming-up-chips');
    // From just above Open all to just below the chip row; the key row that used to sit beside Open all is gone.
    const height = Math.ceil(chips.y + chips.height + 12 - (t.y - 14));
    console.log(`further-ahead-filters crop: 800 x ${height} css`);
    await ctx.save(page, 'further-ahead-filters', { x: 0, y: t.y - 14, width: 800, height });
  },
  async 'shot-ahead'(ctx) {
    // The home page's Further ahead image (landing/shot-ahead.webp, not under guide/shots): 1080 x 980 px at 2x, the
    // heading, the Open all / filter chips row and the first December entries, every card folded.
    const page = await std(ctx, { w: 640, h: 900 });
    // Fold every open card first, so the frame shows several December entries rather than one tall one.
    const toggles = page.getByTestId('coming-up-toggle');
    for (let i = 0; i < await toggles.count(); i += 1) {
      if ((await toggles.nth(i).getAttribute('aria-expanded')) === 'true') await toggles.nth(i).click();
    }
    await page.waitForTimeout(600);
    const h = await box(page, 'further-ahead-heading');
    const sec = await box(page, 'further-ahead');
    console.log(`shot-ahead: section x ${sec.x} w ${sec.width}, heading y ${h.y}`);
    await ctx.save(page, 'shot-ahead', { x: Math.max(0, sec.x - 19), y: h.y - 19, width: sec.width + 38, height: Math.round((sec.width + 38) * 980 / 1080) }, { file: 'shot-ahead.webp', size: [1080, 980] });
  },
  async 'further-ahead-list'(ctx) {
    const page = await std(ctx, { w: 800 });
    const t = await pageBox(page.getByText('Spring tide run').first());
    await ctx.save(page, 'further-ahead-list', { x: 0, y: t.y - 22, width: 600, height: 412 });
  },

  async 'this-week-phone'(ctx) {
    const page = await std(ctx, { w: 390, h: 844, briefing: { verdicts: ctx.M.VERDICT_PLAN } });
    await ctx.save(page, 'this-week-phone', { x: 0, y: 0, width: 390, height: 844 });
  },
  async 'map-phone'(ctx) {
    const page = await std(ctx, { w: 390, h: 844 });
    // The backend's real T+1 sunset carries the seeded Yellow rain warning, so the shot names that weekday.
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(9000);
    await ctx.save(page, 'map-phone', { x: 0, y: 0, width: 390, height: 844 });
  },

  async 'this-week-days'(ctx) {
    const page = await std(ctx, { w: 800, briefing: topicBriefing(), favDates: [`king-tide:${ctx.M.dayIso(0)}`], extra: { '/almanac': addTopicEntries(ctx.M) } });
    const t = await pageBox(page.getByText('This week', { exact: true }).first());
    // Tall enough for the first row of cards to show its sky rows (and the friendly line, when a card has one), and no more: the
    // bottom is the lowest sky row or clear line in the row that holds the first sky row, plus a small margin (the next line, Spread, starts just below).
    const top = t.y - 14;
    const skies = await page.locator('[data-testid="wf-heat-sky"], [data-testid="wf-heat-clear-line"]').evaluateAll(
      (els) => els.map((el) => { const r = el.getBoundingClientRect(); return { y: r.top + window.scrollY, bottom: r.bottom + window.scrollY }; }),
    );
    if (!skies.length) throw new Error('no sky row on the page');
    const rowTop = Math.min(...skies.map((e) => e.y));
    const rowBottom = Math.max(...skies.filter((e) => e.y < rowTop + 150).map((e) => e.bottom));
    await ctx.save(page, 'this-week-days', { x: 0, y: top, width: 800, height: Math.ceil(rowBottom + 5 - top) });
  },
  async 'map-hot-topics'(ctx) {
    const page = await std(ctx, { now: ctx.M.DAYTIME, w: 1000, h: 615, briefing: topicBriefing(), extra: { '/almanac': addTopicEntries(ctx.M) } });
    await openCard(page, cardLabel(ctx.M, 0, 'sunset'));
    await page.waitForTimeout(3500);
    await page.getByTestId('wf-topic-strip-toggle').first().click();
    await page.waitForTimeout(1200);
    const g = await page.getByTestId('wf-topic-strip').boundingBox();
    await ctx.save(page, 'map-hot-topics', { x: g.x - 6, y: g.y - 6, width: g.width + 12, height: g.height + 12 });
  },
  async 'open-map'(ctx) {
    const page = await std(ctx, { now: ctx.M.DAYTIME, w: 1600, h: 900, briefing: topicBriefing(), extra: { '/almanac': addTopicEntries(ctx.M) } });
    await openCard(page, cardLabel(ctx.M, 0, 'sunset'));
    await page.waitForTimeout(3500);
    // A 1600-wide window, so the header is one row; written at the original's 1600 x 376.
    await ctx.save(page, 'open-map', { x: 0, y: 0, width: 1600, height: 376 }, { size: [1600, 376] });
  },
  async 'map-window'(ctx) {
    // A 1600-wide window, where the Best bet pill shows its words and Find follows the next arrow on the same row.
    // The crop is the header bar plus the hot topic chips under it, with padding above and below for the pins.
    const page = await std(ctx, { now: ctx.M.DAYTIME, w: 1600, h: 900, briefing: topicBriefing(), extra: { '/almanac': addTopicEntries(ctx.M) } });
    await openCard(page, cardLabel(ctx.M, 0, 'sunset'));
    await page.waitForTimeout(3500);
    const bx = async (loc) => loc.boundingBox();
    const find = await bx(page.getByTestId('map-screen-find'));
    const chip = await bx(page.getByTestId('wf-topics').getByText('Supermoon', { exact: true }).first());
    const clip = { x: 8, y: 0, width: find.x + find.width + 10 - 8, height: chip.y + chip.height + 14 };
    const pad = { top: 50, bottom: 70 };
    const names = { prev: 'wf-win-prev', next: 'wf-win-next', pill: 'wf-win-pill', region: 'wf-win-verdict-region', pick: 'wf-win-pick-words' };
    const out = { crop: `${clip.width}x${clip.height} css, pad top ${pad.top} bottom ${pad.bottom}`, clipX: clip.x };
    for (const [k, t] of Object.entries(names)) out[k] = await bx(page.getByTestId(t));
    out.kind = await bx(page.getByTestId('wf-win-pill').getByText('Sunset', { exact: true }).first());
    out.when = await bx(page.getByTestId('wf-win-pill').getByText(/^(Tonight|Today)$/).first());
    out.verdict = await bx(page.getByTestId('wf-win-pill').getByText('Worth it').first());
    out.chip = chip;
    out.chipKing = await bx(page.getByTestId('wf-topics').getByText('King tide').first());
    console.log(JSON.stringify(out));
    await ctx.save(page, 'map-window', clip, { pad });
  },
  async 'map-tide'(ctx) {
    const page = await std(ctx, { w: 1000, h: 615, briefing: { windows: { [`${ctx.M.dayIso(1)}:SUNSET`]: { tide: tomorrowTide() } } } });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3500);
    await page.getByTestId('wf-tide-strip-toggle').first().click();
    await page.waitForTimeout(1200);
    const g = await page.getByTestId('wf-tide-strip').boundingBox();
    // Padded on three sides so the numbered pins can sit in the margin beside their labels.
    await ctx.save(page, 'map-tide', { x: g.x - 6, y: g.y - 6, width: g.width + 12, height: g.height + 12 }, { pad: { top: 30, left: 30, right: 30 } });
  },
  async 'further-ahead-tide'(ctx) {
    const page = await std(ctx, { w: 880, h: 900, extra: { '/almanac': bigTideRun(ctx.M) } });
    const r = await box(page, 'coming-up-rail');
    const end = await pageBox(page.getByText('no forecast for these days yet').first());
    const height = Math.ceil(end.y + end.height + 14 - (r.y - 7.5));
    // Padded above so the first two pins sit in the margin, clear of the tags and the prose.
    await ctx.save(page, 'further-ahead-tide', { x: r.x - 2, y: r.y - 7.5, width: 800, height }, { pad: { top: 50 } });
  },
  async 'this-week-warning'(ctx) {
    const page = await std(ctx, { w: 800, h: 900, briefing: { verdicts: ctx.M.VERDICT_PLAN } });
    // Found by the warning lane itself, not a weekday word: the seeded warning sits on the backend's real T+1 sunset, so the
    // weekday moves with the day the shot is taken (and "Mon" first matched Further ahead once the date drifted).
    const t = await pageBox(page.getByText('Yellow warning of rain').first());
    await ctx.save(page, 'this-week-warning', { x: 0, y: t.y - 80, width: 800, height: 595.5 }, { size: [1600, 1191] });
  },
  async 'warn-map-chips'(ctx) {
    const page = await std(ctx, { w: 800, h: 571 });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3500);
    await ctx.save(page, 'warn-map-chips', { x: 0, y: 0, width: 800, height: 342 });
  },
  async 'warn-map-open'(ctx) {
    // Tall enough that the open text ends above the Legend and the tide strip at the foot of the map.
    const page = await std(ctx, { w: 800, h: 700 });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3500);
    await page.getByTestId('map-warning-row').first().click();
    await page.waitForTimeout(1000);
    await ctx.save(page, 'warn-map-open', { x: 0, y: 0, width: 800, height: 560 });
  },
  async 'warn-where'(ctx) {
    // The Amber wind warning (the backend's real T+2 sunset) open on a phone: its row, the Where row, then the full text.
    const page = await std(ctx, { w: 375, h: 812, favDates: [], extraReplace: {} });
    await openCard(page, cardLabel(ctx.M, 2, 'sunset'));
    await page.waitForTimeout(3500);
    await page.getByTestId('map-warning-row').first().click();
    await page.waitForTimeout(1000);
    const b = await page.getByTestId('wf-map-warnings').boundingBox();
    await ctx.save(page, 'warn-where', { x: b.x, y: b.y, width: b.width, height: 500 }, { size: [718, 957] });
  },
  async 'warn-places'(ctx) {
    const page = await std(ctx, { w: 1600, h: 900, scale: 1 });
    // E2eWarningFixture puts the Amber wind warning on the backend's real T+2 sunset, whatever day the shot is taken
    // (the browser clock is fixed, the backend's is not), so name that weekday rather than a fixed one.
    // The guide's alt text for this shot names no weekday for that reason.
    await openCard(page, cardLabel(ctx.M, 2, 'sunset'));
    await page.waitForTimeout(3500);
    // One press on the Where row's "Show on map" picks the places out.
    await page.getByTestId('map-warning-where-toggle').first().click();
    await page.waitForTimeout(2500);
    await ctx.save(page, 'warn-places', { x: 0, y: 0, width: 1600, height: 900 }, { size: [1600, 900] });
  },
  async 'warn-region-label'(ctx) {
    // The Amber wind warning reaches three Lake District places of six: its label says "3 of 6 places" under a text chip.
    const page = await std(ctx, { w: 1600, h: 900 });
    await openCard(page, cardLabel(ctx.M, 2, 'sunset'));
    await page.waitForTimeout(4000);
    const label = page.getByTestId('map-label-region').filter({ hasText: 'Lake District' }).first();
    const b = await label.boundingBox();
    const clip = { x: Math.max(0, b.x - 150), y: Math.max(0, b.y - 70), width: b.width + 300, height: b.height + 150 };
    await ctx.save(page, 'warn-region-label', clip);
  },
  async 'warn-callout'(ctx) {
    const page = await std(ctx, { w: 1564, h: 864, briefing: { summaries: ctx.M.SUMMARIES } });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3000);
    await page.getByTestId('map-label-chip').filter({ hasText: 'Coniston Old Man' }).first().click({ force: true });
    await page.waitForTimeout(2500);
    await ctx.save(page, 'warn-callout', { x: 1161, y: 92, width: 384, height: 319.5 }, { size: [768, 639] });
  },
  async 'quiet-days'(ctx) {
    const page = await std(ctx, { w: 390, h: 844, hint: true, briefing: { ...topicBriefing(), quietDays: [ctx.M.dayIso(0)] },
      extra: { '/almanac': addTopicEntries(ctx.M) },
      extraReplace: { '/user/settings/favourites': () => ({ places: [], areas: [], locationIds: [], dates: [] }) } });
    const t = await pageBox(page.getByText('This week', { exact: true }).first());
    await page.getByText(`Today ${ctx.M.dayNum(0)}`).first().waitFor();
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
    await openCard(page, cardLabel(ctx.M, 0, 'sunrise'));
    await page.waitForTimeout(3500);
    await ctx.save(page, 'map-sunset', { x: 0, y: 0, width: 1000, height: 615 });
  },
  async 'ask-on-map'(ctx) {
    const page = await std(ctx, { w: 1280, h: 786 });
    await openCard(page, cardLabel(ctx.M, 0, 'sunrise'));
    await page.waitForTimeout(2500);
    await page.locator('[data-testid="ask-field"]:visible').last().click();
    await page.waitForTimeout(1500);
    await page.keyboard.type('Sunrise or sunset tomorrow?');
    await page.waitForTimeout(800);
    await ctx.save(page, 'ask-on-map', { x: 0, y: 0, width: 1280, height: 786 }, { size: [1600, 982] });
  },
  async 'map-place-panel'(ctx) {
    const page = await std(ctx, { w: 1564, h: 864, briefing: { summaries: ctx.M.SUMMARIES } });
    await openCard(page, cardLabel(ctx.M, 0, 'sunrise'));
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

/** The served almanac with the king tide and supermoon entries added (a copy of the spring-tide entry's shape), today and tomorrow. */
function addTopicEntries(M) {
  return (a) => {
    const tpl = a.entries.find((e) => e.type === 'spring-tide');
    const d0 = M.dayIso(0);
    const d1 = M.dayIso(1);
    const king = {
      ...tpl, type: 'king-tide', title: 'King tide run', id: `king-tide:${d0}:${d1}`, startDate: d0,
      endDate: d1, metric: '4.4 m', superlative: null, family: 'coastal',
      action: { label: `Show coastal spots for ${M.dayShort(0)} →`, kind: 'coastal-spots', date: d0 },
      dayRanges: [{ date: d0, rangeMetres: 4.4, peak: true }, { date: d1, rangeMetres: 4.3, peak: false }],
    };
    const moon = {
      ...tpl, type: 'supermoon', title: 'Supermoon', id: `supermoon:${d0}:${d0}`, startDate: d0,
      endDate: d0, metric: null, family: 'sun-moon', dayRanges: undefined, tide: null,
      action: { label: `See the plan for ${M.dayShort(0)} →`, kind: 'plan', date: d0 },
    };
    a.entries = [king, moon, ...a.entries];
    return a;
  };
}

/**
 * The first almanac entry becomes a five-day spring tide run (days +5 to +9, peak on day +7) with every field filled. The run
 * starts just past the four days This week draws, so it is a Further ahead entry whichever day the shot is taken.
 */
function bigTideRun(M) {
  return (a) => {
    const tpl = a.entries.find((e) => e.type === 'spring-tide');
    const nbsp = ' ';
    const first = 5;
    const peak = first + 2;
    const last = first + 4;
    const ranges = [3.8, 4.0, 4.1, 4.0, 3.8];
    const percentiles = [43, 35, 33, 35, 43];
    const run = {
      ...tpl, id: `spring-tide:${M.dayIso(first)}:${M.dayIso(last)}`, startDate: M.dayIso(first), endDate: M.dayIso(last),
      superlative: 'Biggest until 22 Jan', metric: '4.1 m', rangeAverageMetres: 3.5,
      tide: { range: 4.1, delta: 0.6, phase: 'HW' },
      aside: 'The other 4 runs in this window ranged 4.0–5.4 m.',
      facts: [
        { segments: [{ text: 'range ', tone: 'base' }, { text: '4.1 m', tone: 'strong' }, { text: " at St. Mary's Lighthouse", tone: 'base' }] },
        { segments: [{ text: `sunrise${nbsp}· no high water within an hour${nbsp}· nearest HW${nbsp}03:57, 3h32${nbsp}before${nbsp}· ${M.dayDow(last)}`, tone: 'base' }] },
        { segments: [{ text: `sunset${nbsp}· `, tone: 'base' }, { text: `HW${nbsp}16:13, at sunset`, tone: 'accent' }, { text: `${nbsp}· ${M.dayDow(last)}`, tone: 'base' }] },
      ],
      action: { label: `Show coastal spots for ${M.dayShort(peak)} →`, kind: 'coastal-spots', date: M.dayIso(peak) },
      dayRanges: ranges.map((rangeMetres, i) => ({
        date: M.dayIso(first + i), rangeMetres, peak: first + i === peak, rangePercentile: percentiles[i],
      })),
    };
    a.entries = a.entries.map((e) => (e === tpl ? run : e));
    return a;
  };
}

/** Opens a heat card's map by its accessible name (the card's own button is under a canvas, so it is dispatched). */
async function openCard(page, label) {
  await page.getByTestId('wf-heat-card-button').filter({ hasText: label instanceof RegExp ? new RegExp(`Open ${label.source}`, "i") : `Open ${label}` }).first().dispatchEvent('click');
}
