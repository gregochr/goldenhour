import { hotTopics, mapTopics, moreTopics, nightTopics, WINDOWS, tomorrowTide } from './mock-topics.mjs';
// One function per screenshot. Each opens its own signed-in page (session.mjs), shapes the screen, and calls save().
// Sizes are the originals' pixel sizes (CSS px x 2), so the pages' width/height attributes still hold.

/**
 * The shots in which a Met Office warning shows on the map. Each is taken dark and light (capture.mjs), and the pages
 * serve the light file to a light system. Each opens a warned window of E2eWarningFixture: tomorrow's sunset (Yellow
 * rain, the Lake District) or day 2's sunset (an updated Amber wind, three regions).
 */
export const WARNING_SHOTS = [
  'map-phone', 'map-phone-home', 'map-split', 'map-sunset', 'open-map', 'warn-map-chips', 'warn-map-open', 'warn-where',
  'warn-places', 'warn-region-label', 'warn-callout',
];

/** A signed-in page with a home postcode, light, bookmarks and (optionally) illustrative briefing content. */
async function std(ctx, { scale = 2, now = null, w = 840, h = 900, hint = false, briefing = {}, favDates = [], extra = {}, extraReplace = {}, force = null, noHome = false } = {}) {
  const { M } = ctx;
  const { page } = await ctx.openSession(ctx.browser, {
    width: w, height: h, scale, now: now || M.NOW,
    patch: {
      // A map picture saves no home, so it draws no home marker, reach rings or origin control.
      '/user/settings': (s) => (noHome ? s : M.settingsWithHome(s, { hint })),
      '/briefing': (b) => M.patchBriefingRatings(M.patchBriefing(b, briefing), force),
      '/forecast': (rows) => M.patchRows(rows, force),
      '/briefing/evaluate/scores': (rows) => M.patchRows(
        rows.map((r) => (briefing.summaries?.[r.locationName] ? { ...r, summary: briefing.summaries[r.locationName] } : r)),
        force,
      ),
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
  if (n === 1) return `Tomorrow ${kind}`;
  // From day 2 the card names the day as "Sat 19" (the three-letter weekday and the date, the space possibly a no-break one).
  return new RegExp(`${M.dayWeekday(n).slice(0, 3)}\\s${M.dayNum(n)} ${kind}`);
}

/** The viewport width at which the Find panel is 1153:1036 with the results below. */
const FIND_WIDTH = 706;

export const SHOTS = {
  async 'this-week-top'(ctx) {
    const page = await std(ctx);
    const m = await box(page, 'window-first-masthead');
    // Down to the lens bar's foot: Your places now sits under it, and this figure shows the masthead and the filters only.
    await ctx.save(page, 'this-week-top', { x: 0, y: m.y - 10, width: 840, height: 148 });
  },
  async menu(ctx) {
    const page = await std(ctx);
    await page.getByTestId('masthead-menu-button').click();
    await page.waitForTimeout(500);
    const b = await box(page, 'masthead-menu-button');
    await ctx.save(page, 'menu', { x: b.x + b.width + 20 - 400, y: 51, width: 400, height: 260 });
  },
  async 'your-places-row'(ctx) {
    // Two of the three places share today's sunset word, so the line shows them grouped under it.
    const page = await std(ctx, { w: 960, force: { [`${ctx.M.dayIso(0)}:SUNSET`]: SHARED_SUNSET } });
    // The strip now sits ABOVE the This week bar: crop to it (the line, its rule and a little air), 960 wide so all three
    // places fit on one line, scaled by 5/3 to the page's 1600 px figure width.
    const t = await box(page, 'your-places');
    const height = Math.ceil(t.height + 24);
    await ctx.save(page, 'your-places-row', { x: 0, y: t.y - 12, width: 960, height }, { size: [1600, Math.round(height * 1600 / 960)] });
  },
  async 'further-ahead-filters'(ctx) {
    const page = await std(ctx, { w: 800 });
    const bar = await box(page, 'further-ahead-bar');
    const rows = page.getByTestId('coming-up-row');
    const third = await pageBox(rows.nth(2));
    // From just above the sticky bar (the heading, with the filter chips right of it, no counts) to the foot of the third
    // one-line row, so the shot shows the chips and what they filter.
    const y = bar.y - 10;
    const height = Math.ceil(third.y + third.height + 10 - y);
    console.log(`further-ahead-filters crop: 800 x ${height} css`);
    await ctx.save(page, 'further-ahead-filters', { x: 0, y, width: 800, height });
  },
  async 'shot-ahead'(ctx) {
    // The home page's Further ahead image (landing/shot-ahead.webp, not under guide/shots): 1080 x 980 px at 2x, the
    // sticky bar (heading and filter chips) and the first December entries as one-line rows, every row closed.
    const page = await std(ctx, { w: 920, h: 900 });
    const h = await box(page, 'further-ahead-heading');
    const sec = await box(page, 'further-ahead');
    console.log(`shot-ahead: section x ${sec.x} w ${sec.width}, heading y ${h.y}`);
    // From just above the heading to just below the last row, so no footer strip shows; scaled to 1080 px wide (the page's
    // width attribute), with the height that keeps the crop's proportions (printed here, for the height attribute).
    const rows = page.getByTestId('coming-up-row');
    const last = await pageBox(rows.nth((await rows.count()) - 1));
    const y = h.y - 19;
    const clip = { x: Math.max(0, sec.x - 19), y, width: sec.width + 38, height: Math.ceil(last.y + last.height + 19 - y) };
    const size = [1080, Math.round((clip.height * 1080) / clip.width)];
    console.log(`shot-ahead: ${size[0]} x ${size[1]} px`);
    await ctx.save(page, 'shot-ahead', clip, { file: 'shot-ahead.webp', size });
  },
  async 'further-ahead-list'(ctx) {
    // The seeded almanac's tide run has no difference from an average tide worth showing: give the opened run a realistic one.
    const page = await std(ctx, { w: 760, extra: { '/almanac': realisticDelta } });
    // Rows start closed. Open the first tide run, so the shot shows a one-line row beside an opened one: the countdown and
    // the sentence, the facts line, the day buttons with their caption, and Watch this date.
    const tide = page.getByTestId('coming-up-entry').filter({ hasText: 'Spring tide run' }).first();
    await tide.getByTestId('coming-up-row').click();
    // Back to the top before measuring: a scrolled page draws the sticky bar stuck over the rows, not in their place.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    const bar = await box(page, 'further-ahead-bar');
    // The row just below the opened entry, so the shot shows one-line rows on both sides of it; the crop starts at the sticky bar
    // (heading and filter chips).
    const next = await pageBox(tide.locator('xpath=following-sibling::*[1]'));
    const y = bar.y - 10;
    const height = Math.ceil(next.y + next.height + 12 - y);
    console.log(`further-ahead-list crop: 760 x ${height} css`);
    await ctx.save(page, 'further-ahead-list', { x: 0, y, width: 760, height });
  },

  async 'this-week-phone'(ctx) {
    // No bookmarks, so today's cards are on the first screen; the Best bet sits on a Worth it sunset (the amber ring).
    // 430 x 829 keeps the home page's map picture's shape beside it, and is wide enough for the whole week line.
    const page = await std(ctx, {
      w: 430, h: 829, briefing: { bestOn: '0:SUNSET' }, force: { [`${ctx.M.dayIso(0)}:SUNSET`]: COAST_SUNRISE },
      extraReplace: { '/user/settings/favourites': () => ({ places: [], areas: [], locationIds: [], dates: [] }) },
    });
    await ctx.save(page, 'this-week-phone', { x: 0, y: 0, width: 430, height: 829 });
  },
  async 'map-phone'(ctx) {
    const page = await std(ctx, { w: 390, h: 844 });
    // The backend's real T+1 sunset carries the seeded Yellow rain warning, so the shot names that weekday.
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(9000);
    await ctx.save(page, 'map-phone', { x: 0, y: 0, width: 390, height: 844 });
  },

  async 'this-week-days'(ctx) {
    // The King tide lane names the best place of today's windows, which must be a coastal one.
    // Mist and sea mist share a lane, and with snow, dust and an inversion today has one more lane than it shows.
    const page = await std(ctx, {
      w: 800, briefing: { ...topicBriefing(), hotTopics: [...hotTopics(), ...moreTopics(ctx.M.dayIso(0))], bestOn: '0:SUNRISE' },
      favDates: [`king-tide:${ctx.M.dayIso(0)}`], extra: { '/almanac': addTopicEntries(ctx.M) },
      force: { [`${ctx.M.dayIso(0)}:SUNRISE`]: COAST_SUNRISE },
    });
    // From the Your places line, which now sits above the This week bar.
    const t = await box(page, 'your-places');
    const top = t.y - 14;
    // Down to the lanes under the cards (and their "+N more"), so one picture shows a day's whole order.
    const lanes = await page.locator('[data-testid="wf-lane-grid"]')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().bottom + window.scrollY));
    if (!lanes.length) throw new Error('no lanes under the cards');
    await ctx.save(page, 'this-week-days', { x: 0, y: top, width: 800, height: Math.ceil(Math.max(...lanes) + 14 - top) });
  },
  async 'map-hot-topics'(ctx) {
    const page = await std(ctx, { now: ctx.M.DAYTIME, w: 1000, h: 615, briefing: topicBriefing(), extra: { '/almanac': addTopicEntries(ctx.M) } });
    await openCard(page, cardLabel(ctx.M, 0, 'sunset'));
    await page.waitForTimeout(3500);
    // Fell F5j: the hot topics are back on the map, as chips after the toolbar's buttons. Two are switched on (the king tide
    // marks the coast, the mist marks the Dales), so the shot shows each marking its own places.
    await page.getByTestId('map-callout-close').first().click();
    await page.waitForTimeout(800);
    await page.getByTestId('wf-topic-chip-KING_TIDE').click();
    await page.getByTestId('wf-topic-chip-MIST').click();
    await page.waitForTimeout(2500);
    // The map's top-left: the toolbar, the chips and the places the two topics mark (the king tide on the coast, the mist in
    // the Dales), written at 1028 px wide (the page's width attribute) with the height that keeps the crop's proportions.
    const row = await page.getByTestId('wf-topics').boundingBox();
    const clip = { x: 15, y: Math.round(row.y - 14), width: 820, height: 368 };
    const size = [1028, Math.round((clip.height * 1028) / clip.width)];
    console.log(`map-hot-topics: ${size[0]} x ${size[1]} px`);
    await ctx.save(page, 'map-hot-topics', clip, { size });
  },
  async 'open-map'(ctx) {
    const page = await std(ctx, { w: 1600, h: 900, force: coastTomorrowSunset(ctx.M), briefing: topicBriefing(), extra: { '/almanac': addTopicEntries(ctx.M) } });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3500);
    await fillWindow(page);
    // A 1600-wide window, so the header is one row; the whole window, written at the page's 1600 x 900.
    await ctx.save(page, 'open-map', { x: 0, y: 0, width: 1600, height: 900 }, { size: [1600, 900] });
  },
  async 'map-window'(ctx) {
    // A 1600-wide window, where the Best bet pill shows its words and Find follows the next arrow on the same row.
    // The crop is the header bar with the window menu CLOSED (the hot topic chips left it for the pull-down, Fell F5e), with padding above and below for the pins.
    const page = await std(ctx, { now: ctx.M.DAYTIME, w: 1600, h: 900, briefing: topicBriefing(), extra: { '/almanac': addTopicEntries(ctx.M) } });
    await openCard(page, cardLabel(ctx.M, 0, 'sunset'));
    await page.waitForTimeout(3500);
    const bx = async (loc) => loc.boundingBox();
    const find = await bx(page.getByTestId('map-screen-find'));
    const head = await bx(page.getByTestId('map-screen-header'));
    // Just the header's own bar: the toolbar (Fell F5f) starts straight under it and is not part of this figure.
    const clip = { x: 8, y: 0, width: find.x + find.width + 10 - 8, height: head.y + head.height + 2 };
    const pad = { top: 50, bottom: 70 };
    const total = { w: clip.width, h: clip.height + pad.top + pad.bottom };
    const pill = await bx(page.getByTestId('wf-win-pill'));
    // Each pin's class name is printed (percentages of the saved image), measured from the elements, never guessed.
    const f = (v) => v.toFixed(1).replace('.', '_').replace(/_0$/, '');
    const cls = (n, x, y) => console.log(`map-window pin ${n}: xy-${f(((x - clip.x) / total.w) * 100)}-${f((y / total.h) * 100)}`);
    const top = 26;
    const below = total.h * 0.76;
    const mid = (b) => b.x + b.width / 2;
    const modes = await bx(page.getByTestId('sun-night-switch'));
    const prev = await bx(page.getByTestId('wf-win-prev'));
    const next = await bx(page.getByTestId('wf-win-next'));
    const when = await bx(page.getByTestId('wf-win-pill').locator('.wf-win-label'));
    const pick = await bx(page.getByTestId('wf-win-pick-words'));
    const verdict = await bx(page.getByTestId('wf-win-pill').getByText('Worth it').first());
    const region = await bx(page.getByTestId('wf-win-verdict-region'));
    cls(1, mid(modes), top);
    cls(2, mid(prev), top);
    cls(3, mid(when), top);
    cls(4, mid(pick), top);
    cls(5, mid(verdict), top);
    cls(6, mid(region), below);
    cls(7, pill.x + pill.width - 16, below);
    cls(8, mid(next), top);
    console.log(`map-window: image ${total.w} x ${total.h} css`);
    await ctx.save(page, 'map-window', clip, { pad });
  },
  /** The first-visit question on its own card, as a reader with a home saved and nothing answered sees it. */
  async 'shoot-question'(ctx) {
    const page = await std(ctx, {
      w: 640, h: 900,
      extra: {
        '/user/settings': (s) => ctx.M.settingsWithHome(
          { ...s, interestsAsked: false, nightSkyEvents: true, darkSkyNights: false }, {},
        ),
      },
    });
    const card = page.getByTestId('postcode-prompt').locator('.card');
    await card.waitFor();
    await ctx.save(page, 'shoot-question', await pageBox(card));
  },
  /** This week's night cards: an aurora, a meteor shower and a dark-sky night worth it (all made up). */
  async 'night-cards'(ctx) {
    const page = await std(ctx, {
      w: 800, briefing: { hotTopics: nightTopics(ctx.M) },
      extra: {
        '/user/settings': (s) => ctx.M.settingsWithHome({ ...s, darkSkyNights: true, nightSkyEvents: true }, {}),
        '/nights': ctx.M.patchNights,
      },
    });
    // The lanes under the day cards only: the night cards are what this picture shows.
    const lanes = await page.locator('[data-testid="wf-lane-grid"]')
      .evaluateAll((els) => els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top + window.scrollY, bottom: r.bottom + window.scrollY };
      }));
    if (!lanes.length) throw new Error('no lanes under the cards');
    // The grid starts 7px under the cards, so 4px above it shows none of them.
    const top = Math.floor(Math.min(...lanes.map((l) => l.top)) - 4);
    await ctx.save(page, 'night-cards', { x: 0, y: top, width: 800, height: Math.ceil(Math.max(...lanes.map((l) => l.bottom)) + 14 - top) });
  },
  /** The Night map: a dark-sky night, an aurora night and a meteor shower night (all made up). */
  async 'night-map'(ctx) {
    await nightMap(ctx, 'night-map', 0, 'night');
  },
  async 'night-aurora'(ctx) {
    await nightMap(ctx, 'night-aurora', 1, 'aurora');
  },
  async 'night-meteor'(ctx) {
    await nightMap(ctx, 'night-meteor', 3, 'night');
  },
  async 'map-tide'(ctx) {
    const page = await std(ctx, { w: 1280, h: 720, briefing: { windows: { [`${ctx.M.dayIso(1)}:SUNSET`]: { tide: tomorrowTide() } } } });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3500);
    // The strip opens from the toolbar's Tide button (Fell F5f); it has no collapsed row any more.
    await page.getByTestId('map-tide-button').click();
    await page.waitForTimeout(1200);
    const strip = page.getByTestId('wf-tide-strip');
    const g = await strip.boundingBox();
    // Padded on three sides so the numbered pins can sit in the margin beside their labels.
    const pad = { top: 30, left: 30, right: 30 };
    const clip = { x: g.x - 6, y: g.y - 6, width: g.width + 12, height: g.height + 12 };
    const total = { w: clip.width + pad.left + pad.right, h: clip.height + pad.top };
    // The pin classes the guide's figure uses, measured from the elements themselves (percentages of the saved image).
    const f = (v) => v.toFixed(1).replace('.', '_').replace(/_0$/, '');
    const cls = (n, x, y) => console.log(`map-tide pin ${n}: xy-${f(((x - clip.x + pad.left) / total.w) * 100)}-${f(((y - clip.y + pad.top) / total.h) * 100)}`);
    const mid = (b) => b.x + b.width / 2;
    const midY = (b) => b.y + b.height / 2;
    const bx = (loc) => loc.first().boundingBox();
    const state = await bx(strip.getByTestId('wf-tide-strip-state'));
    const toggle = await bx(strip.getByTestId('wf-tide-strip-toggle'));
    const chart = await bx(strip.getByTestId('wf-tide-strip-chart'));
    const levelMid = await bx(strip.getByText('MID', { exact: true }));
    const sunrise = await bx(strip.locator('.wf-tide-strip-sun-label').first());
    const hw = await bx(strip.locator('.wf-tide-strip-extreme').nth(2));
    const dot = await bx(strip.getByTestId('wf-tide-strip-dot'));
    const foot = await bx(strip.getByTestId('wf-tide-strip-footer').locator('span').first());
    const beyond = await bx(strip.locator('.wf-tide-strip-beyond, .wf-tide-strip-next'));
    const axisY = chart.y + chart.height + 14;
    cls(1, mid(state), g.y - 14);
    cls(2, g.x - 14, midY(levelMid));
    cls(3, g.x + g.width + 14, chart.y + chart.height * 0.3);
    cls(4, mid(sunrise), axisY);
    cls(5, mid(hw) + 45, axisY);
    cls(6, dot.x + dot.width + 26, midY(dot));
    cls(7, g.x - 14, midY(foot));
    cls(8, g.x + g.width + 14, midY(beyond));
    cls(9, mid(toggle), g.y - 14);
    console.log(`map-tide: image ${total.w} x ${total.h} css`);
    await ctx.save(page, 'map-tide', clip, { pad });
  },
  async 'further-ahead-tide'(ctx) {
    const page = await std(ctx, { w: 880, h: 900, extra: { '/almanac': bigTideRun(ctx.M) } });
    // The spring tide period (BIGGEST UNTIL 22 Jan) opened by its own row, as a reader opens it.
    const run = page.getByTestId('coming-up-entry').filter({ hasText: 'Biggest until 22 Jan' }).first();
    await run.getByTestId('coming-up-row').click();
    await page.waitForTimeout(500);
    const r = await pageBox(run);
    // A little air above the row for the first two pins, and a left margin for the line pins; the clip is the entry's own
    // width plus its borders, so neither side is cut.
    const pad = { top: 30, left: 30 };
    const clip = { x: r.x - 2, y: r.y - 4, width: Math.ceil(r.width + 4), height: Math.ceil(r.height + 8) };
    const total = { w: clip.width + pad.left, h: clip.height + pad.top };
    // The pin positions the guide's figure uses are printed as the CSS class names guide.css needs, measured from the
    // elements themselves (percentages of the saved image), never guessed.
    const box2 = async (loc) => {
      const b = await pageBox(loc);
      return { l: b.x - clip.x + pad.left, t: b.y - clip.y + pad.top, w: b.width, h: b.height };
    };
    const cls = (n, x, y) => {
      const f = (v) => v.toFixed(1).replace('.', '_').replace(/_0$/, '');
      console.log(`further-ahead-tide pin ${n}: xy-${f((x / total.w) * 100)}-${f((y / total.h) * 100)}`);
    };
    const sup = await box2(run.getByTestId('coming-up-superlative'));
    const met = await box2(run.getByTestId('coming-up-metric'));
    const cd = await box2(run.getByTestId('coming-up-countdown'));
    const dl = await box2(run.getByTestId('coming-up-tide-sparkline-label'));
    const sunset = await box2(run.getByTestId('coming-up-fact').nth(2));
    const thr = await box2(run.getByTestId('coming-up-threshold'));
    const chips = await box2(run.getByTestId('coming-up-day-chips'));
    const peak = await box2(run.locator('[data-testid="coming-up-day-chip"][data-peak="true"]'));
    const peakPill = await box2(run.locator('[data-tier="peak"] .wf-cu-day-range-pill'));
    const cap = await box2(run.getByTestId('coming-up-day-chips-note'));
    cls(1, sup.l + sup.w / 2, 15);
    cls(2, met.l + met.w / 2, 15);
    cls(3, 15, cd.t + cd.h / 2);
    cls(4, 15, dl.t + dl.h / 2);
    cls(5, sunset.l + sunset.w + 16, sunset.t + sunset.h / 2);
    cls(6, 15, thr.t + thr.h / 2);
    cls(7, 15, chips.t + chips.h / 2);
    // Above the peak day's top-N% pill: the metres row sits directly under its chip, so a pin below would cover it.
    cls(8, peak.l + peak.w / 2, peakPill.t - 14);
    cls(9, cap.l + cap.w + 18, cap.t + cap.h / 2);
    console.log(`further-ahead-tide: image ${total.w} x ${total.h} css`);
    await ctx.save(page, 'further-ahead-tide', clip, { pad });
  },
  async 'this-week-warning'(ctx) {
    // Today's sunrise is forced Poor, so the Best bet moves to tomorrow's sunrise, a Worth it card.
    const page = await std(ctx, { w: 800, h: 900, briefing: { verdicts: ctx.M.VERDICT_PLAN, bestOn: '1:SUNRISE' } });
    // Found by the warning lanes themselves, not a weekday word: the seeded warning sits on the backend's real T+1 sunset, so
    // the weekday moves with the day the shot is taken (and "Mon" first matched Further ahead once the date drifted).
    // From above the first lane (above the cards) to under the last (a Yellow one, below them): the height follows.
    const t = await box(page, 'wf-warning-lane');
    const ends = await page.getByTestId('wf-warning-lane-item')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().bottom + window.scrollY));
    // 62px above the first lane takes in the day headings and nothing of the This week bar over them.
    const top = t.y - 62;
    await ctx.save(page, 'this-week-warning', { x: 0, y: top, width: 800, height: Math.ceil(Math.max(...ends) + 10 - top) });
  },
  async 'warn-map-chips'(ctx) {
    // The window is the picture's own size, so the credit bar at its foot is in it.
    const page = await std(ctx, { w: 800, h: 342 });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3500);
    await page.getByTestId('map-warning-chip').first().waitFor();
    await fillWindow(page);
    await ctx.save(page, 'warn-map-chips', { x: 0, y: 0, width: 800, height: 342 });
  },
  async 'warn-map-open'(ctx) {
    // The popover scrolls inside itself, so it ends above the credit bar at whatever height the window is.
    const page = await std(ctx, { w: 800, h: 560 });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3500);
    await fillWindow(page);
    await page.getByTestId('map-warning-chip').first().click();
    await page.getByTestId('map-warning-region').waitFor();
    await page.waitForTimeout(1000);
    await ctx.save(page, 'warn-map-open', { x: 0, y: 0, width: 800, height: 560 });
  },
  async 'warn-where'(ctx) {
    // The Amber wind warning (the backend's real T+2 sunset) open on a phone: its chip, then the popover with the Where row
    // and the full text.
    // The window's height keeps the whole popover, its foot included, inside the picture's shape.
    const page = await std(ctx, { w: 375, h: 741 });
    await openCard(page, cardLabel(ctx.M, 2, 'sunset'));
    await page.waitForTimeout(3500);
    const chip = page.getByTestId('map-warning-chip').first();
    await chip.click();
    const popover = page.getByTestId('map-warning-region');
    await popover.waitFor();
    await page.waitForTimeout(1000);
    // From the chips to as far down as the picture's 630 x 864 shape reaches at the popover's width.
    const c = await page.getByTestId('map-warning-chips').boundingBox();
    const b = await popover.boundingBox();
    const width = b.width + 16;
    const clip = { x: b.x - 8, y: c.y - 8, width, height: Math.round((width * 864) / 630) };
    console.log(`warn-where: popover ends ${Math.round(b.y + b.height - clip.y)} of ${clip.height} css px`);
    await ctx.save(page, 'warn-where', clip, { size: [630, 864] });
  },
  async 'warn-places'(ctx) {
    const page = await std(ctx, { w: 1600, h: 900, scale: 1 });
    // E2eWarningFixture puts the Amber wind warning on the backend's real T+2 sunset, whatever day the shot is taken
    // (the browser clock is fixed, the backend's is not), so name that weekday rather than a fixed one.
    // The guide's alt text for this shot names no weekday for that reason.
    await openCard(page, cardLabel(ctx.M, 2, 'sunset'));
    await page.waitForTimeout(3500);
    // The chip opens the popover; "Pick out these N places" in it turns the lens on and closes it, so the lens strip
    // and the places it picks out are in clear view.
    await fillWindow(page);
    await page.getByTestId('map-warning-chip').first().click();
    await page.getByRole('button', { name: /^Pick out these/ }).first().click();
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
    // Centred on the label, at the picture's 902 x 358 shape.
    const width = Math.max(451, Math.ceil(b.width + 120));
    const height = Math.round((width * 358) / 902);
    const clip = { x: Math.max(0, b.x + b.width / 2 - width / 2), y: Math.max(0, b.y + b.height / 2 - height / 2), width, height };
    await ctx.save(page, 'warn-region-label', clip, { size: [902, 358] });
  },
  async 'warn-callout'(ctx) {
    const page = await std(ctx, { w: 1564, h: 864, briefing: { summaries: ctx.M.SUMMARIES } });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3000);
    await page.getByTestId('map-label-chip').filter({ hasText: 'Coniston Old Man' }).first().click({ force: true });
    await page.waitForTimeout(2500);
    // The docked panel from its own top edge, at the picture's 768 x 638 shape.
    const p = await page.getByTestId('map-callout').boundingBox();
    console.log(`warn-callout panel: ${p.x},${p.y} ${p.width} x ${p.height} css`);
    await ctx.save(page, 'warn-callout', { x: p.x + (p.width - 384) / 2, y: p.y, width: 384, height: 319 }, { size: [768, 638] });
  },
  async 'quiet-days'(ctx) {
    // Today is quiet, so the Best bet moves to tomorrow's sunrise.
    const page = await std(ctx, { w: 390, h: 844, hint: true, briefing: { ...topicBriefing(), quietDays: [ctx.M.dayIso(0)], bestOn: '1:SUNRISE' },
      extra: { '/almanac': addTopicEntries(ctx.M) },
      extraReplace: { '/user/settings/favourites': () => ({ places: [], areas: [], locationIds: [], dates: [] }) } });
    // The one-time hint now sits ABOVE the This week heading, so the crop starts at the hint.
    const t = await box(page, 'your-places-hint');
    const fold = page.getByTestId('wf-quiet-fold').first();
    await fold.waitFor();
    const f = await pageBox(fold);
    // From just above the hint (which stands in Your places' place, above This week) to just below the folded quiet day's bar.
    await ctx.save(page, 'quiet-days', { x: 0, y: t.y - 14, width: 390, height: Math.ceil(f.y + f.height + 14 - (t.y - 14)) });
  },
  async 'aurora-banner'(ctx) {
    // The open card is 145 css px tall at any width: 1088 wide gives the picture's own 1568 x 236 shape.
    const page = await std(ctx, { w: 1088, now: ctx.M.DAYTIME, extraReplace: auroraMocks(ctx.M) });
    await page.getByTestId('aurora-banner-toggle').click();
    await page.waitForTimeout(3500);
    const b = await box(page, 'aurora-banner');
    await ctx.save(page, 'aurora-banner', { x: b.x - 6, y: b.y - 8, width: b.width + 12, height: b.height + 16 }, { size: [1568, 236] });
  },
  async 'aurora-strip'(ctx) {
    const page = await std(ctx, { w: 800, now: ctx.M.DAYTIME, extraReplace: auroraMocks(ctx.M) });
    await page.waitForTimeout(1500);
    const b = await box(page, 'aurora-banner');
    await ctx.save(page, 'aurora-strip', { x: 0, y: b.y - 8, width: 800, height: b.height + 16 });
  },
  async 'map-sunset'(ctx) {
    const page = await std(ctx, { w: 1000, h: 615, force: coastTomorrowSunset(ctx.M) });
    await openCard(page, cardLabel(ctx.M, 1, 'sunset'));
    await page.waitForTimeout(3500);
    // A desktop opens the window's best place by itself; the picture is of the whole map.
    const close = page.getByTestId('map-callout-close');
    if (await close.count()) {
      await close.first().click();
      await page.waitForTimeout(1500);
      // A resize redraws the heat field at the map's full width.
      await page.setViewportSize({ width: 1000, height: 616 });
      await page.setViewportSize({ width: 1000, height: 615 });
      await page.waitForTimeout(2000);
    }
    await fillWindow(page);
    await ctx.save(page, 'map-sunset', { x: 0, y: 0, width: 1000, height: 615 });
  },
  // A folding phone's open screen (foldable-layout-plan.md §7.5): sideways as a book, upright split at the fold.
  async 'map-book'(ctx) {
    await openPlaceAt(ctx, 'map-book', 951, 585);
  },
  async 'map-split'(ctx) {
    await openPlaceAt(ctx, 'map-split', 669, 867, { day: 1, kind: 'sunset' });
  },
  async 'ask-on-map'(ctx) {
    const page = await std(ctx, { w: 1280, h: 786, force: { [`${ctx.M.dayIso(0)}:SUNRISE`]: COAST_SUNRISE } });
    await openCard(page, cardLabel(ctx.M, 0, 'sunrise'));
    await page.waitForTimeout(2500);
    await page.locator('[data-testid="ask-field"]:visible').last().click();
    await page.waitForTimeout(1500);
    // The first press only brings the field's code in here; a second press (Space on the focused field) opens the dock.
    // Text typed before the dock opens is lost, so fill the box once it is live.
    const input = page.locator('[data-testid="ask-input"]');
    if (await input.evaluate((el) => Boolean(el.closest('[inert]')))) await page.keyboard.press('Space');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="ask-input"]');
      return Boolean(el) && !el.closest('[inert]');
    });
    await input.fill('Sunrise or sunset tomorrow?');
    await input.focus();
    await page.waitForTimeout(800);
    await ctx.save(page, 'ask-on-map', { x: 0, y: 0, width: 1280, height: 786 }, { size: [1600, 982] });
  },
  async 'map-place-panel'(ctx) {
    const page = await tomorrowSunrise(ctx, { w: 1365, h: 784 });
    await fillWindow(page);
    await openPlace(page, 'Craster Rocks');
    await ctx.save(page, 'map-place-panel', { x: 0, y: 0, width: 1365, height: 784 }, { size: [1365, 784] });
  },
  async 'bookmark-undo'(ctx) {
    // No bookmarks to begin with, so the press adds one and the Undo message shows.
    const page = await tomorrowSunrise(ctx, {
      // Wide enough that the crop's left edge clears the legend and the centred Undo message sits inside it.
      w: 1500, h: 717, extraReplace: { '/user/settings/favourites': () => ({ places: [], areas: [], locationIds: [], dates: [] }) },
    });
    await fillWindow(page);
    await openPlace(page, 'Druridge Bay');
    await page.getByRole('button', { name: /^Bookmark( Druridge Bay)?$/ }).first().click();
    await page.waitForTimeout(1200);
    // The right-hand part of the window, from under the header: the panel and the message.
    const header = await page.locator('.wf-map-screen-head').boundingBox();
    const y = Math.ceil(header.y + header.height);
    await ctx.save(page, 'bookmark-undo', { x: 1500 - 946, y, width: 946, height: 664 }, { size: [1316, 923] });
  },
  async 'find-open'(ctx) {
    // Tomorrow's sunrise is Worth it and tomorrow's sunset Maybe, so the results show more than one word.
    const spots = Object.keys(COAST_SUNRISE);
    const capped = (most) => Object.fromEntries(spots.map((spot) => [spot, Math.min(COAST_SUNRISE[spot], most)]));
    const force = { [`${ctx.M.dayIso(1)}:SUNRISE`]: capped(4), [`${ctx.M.dayIso(1)}:SUNSET`]: capped(3) };
    // The panel's height does not depend on its width, so this width gives it the picture's 1153 x 1036 shape.
    // Wider than tall, so the page keeps its desktop layout.
    const page = await std(ctx, { w: FIND_WIDTH, h: 680, force });
    await page.keyboard.press('Control+k');
    const input = page.getByRole('combobox').first();
    await input.waitFor();
    // "or" matches something in every group: Tomorrow, two regions, a sub-region and two places.
    await input.fill('or');
    await page.addStyleTag({ content: '.wf-search-panel{border-radius:0!important}' });
    await page.waitForTimeout(1500);
    const d = await pageBox(page.locator('.wf-search-panel'));
    console.log(`find-open panel: ${d.width} x ${d.height} css`);
    await ctx.save(page, 'find-open', { x: d.x, y: d.y, width: d.width, height: d.height }, { size: [1153, 1036] });
  },
  async 'map-phone-home'(ctx) {
    // The home page's phone picture (landing/map-phone.webp): 426 x 822 css px at 1.5x is its 639 x 1233.
    // Tomorrow's sunset, the seeded Yellow rain warning's window.
    const page = await tomorrowSunset(ctx, { w: 426, h: 822, scale: 1.5 });
    await page.waitForTimeout(6000);
    await ctx.save(page, 'map-phone-home', { x: 0, y: 0, width: 426, height: 822 }, { file: 'map-phone.webp' });
  },
};

/** Today's sunrise with the Lake District best, for the two folding-phone pictures: the made-up write-up's place is 5★. */
const LAKES_SUNRISE = {
  'Coniston Old Man': 5, Haweswater: 5, Loweswater: 4, 'Kentmere Pike': 4, Blencathra: 2, 'Wast Water': 2,
  Ingleborough: 4, 'Simons Seat': 3, 'Malham Cove': 2, 'Hardraw Force': 3, 'Buckden Pike': 2, 'Cautley Spout': 3,
  'Craster Rocks': 3, 'Druridge Bay': 3, 'Bamburgh Beach': 2, 'Simonside Ridge': 3, 'Housesteads Crags': 2, 'Cheviot Edge': 2,
};

/** Today's sunrise with the Northumberland Coast best (Craster Rocks), for the whole-map picture. */
const COAST_SUNRISE = {
  'Craster Rocks': 5, 'Simonside Ridge': 4, 'Druridge Bay': 4, 'Housesteads Crags': 4, 'Bamburgh Beach': 3, 'Cheviot Edge': 3,
  Haweswater: 4, 'Coniston Old Man': 4, Loweswater: 3, 'Kentmere Pike': 3, Blencathra: 2, 'Wast Water': 1,
  Ingleborough: 3, 'Malham Cove': 2, 'Hardraw Force': 2, 'Buckden Pike': 1, 'Simons Seat': 2, 'Cautley Spout': 2,
};

/** A Moderate aurora night: the alert, the live places, the stored nights and the small map's line. */
/** Opens the Night map of day `day` by its address and saves it whole. */
async function nightMap(ctx, name, day, view) {
  const page = await std(ctx, {
    w: 1280, h: 720, noHome: true, briefing: { hotTopics: nightTopics(ctx.M) },
    extra: {
      '/user/settings': (s) => ({ ...s, darkSkyNights: true, nightSkyEvents: true, interestsAsked: true, postcodePromptDue: false }),
      '/nights': ctx.M.patchNights,
      '/locations': ctx.M.darkSkyRoster,
    },
    extraReplace: {
      ...auroraMocks(ctx.M),
      '/aurora/forecast/results': () => ctx.M.auroraResults(day),
      '/astro/conditions': () => ctx.M.darkSkyRows(day),
      '/astro/conditions/available-dates': () => [0, 1, 2, 3].map((n) => ctx.M.dayIso(n)),
    },
  });
  await page.evaluate((hash) => { window.location.hash = hash; }, `#map/${ctx.M.dayIso(day)}/${view}`);
  await page.reload();
  await page.getByTestId('map-screen').waitFor({ timeout: 20000 });
  await page.waitForTimeout(6000);
  await ctx.save(page, name, { x: 0, y: 0, width: 1280, height: 720 }, { size: [1600, 900] });
}

function auroraMocks(M) {
  return {
    '/aurora/status': () => M.auroraStatus(),
    '/aurora/locations': () => M.auroraLocations(),
    '/aurora/forecast/results': () => M.auroraResults(),
    '/aurora/forecast/results/available-dates': () => [M.dayIso(0), M.dayIso(1)],
    '/aurora/viewline': () => M.auroraViewline(),
    '/aurora/viewline/forecast': () => M.auroraViewline(),
  };
}

/** Tomorrow's sunrise with the coast best. */
function coastTomorrow(M) {
  return { [`${M.dayIso(1)}:SUNRISE`]: COAST_SUNRISE };
}

/** Tomorrow's sunset with the coast best. */
function coastTomorrowSunset(M) {
  return { [`${M.dayIso(1)}:SUNSET`]: COAST_SUNRISE };
}

/**
 * The map on day `day`'s `kind` window, with no home saved, mist and snow on that window, an aurora night in the list and
 * a written summary and history for its places.
 */
async function mapOn(ctx, { day, kind, force, now = null, w, h, scale = 2, extraReplace = {} }) {
  const summaries = {
    'Craster Rocks': 'Thin high cloud over a clear eastern horizon should catch warm colour just before the sun is up.',
    'Druridge Bay': 'A clear eastern horizon with some high cloud, so colour looks likely as the sun comes up.',
  };
  const rated = (daysAgo, stars) => ({
    at: new Date(Date.parse(ctx.M.NOW) - daysAgo * 86400000).toISOString(), state: 'RATED', stars, tooChangeable: false,
  });
  const history = () => ({
    points: [rated(2, 3), rated(1, 4), rated(0.02, 5)],
    move: { from: 4, to: 5, at: rated(0.02, 5).at, acrossGap: false },
    reason: null,
  });
  const hotTopics = mapTopics(ctx.M.dayIso(day), kind.toUpperCase());
  const page = await std(ctx, {
    w, h, scale, now, noHome: true, briefing: { summaries, hotTopics }, force,
    extraReplace: { ...auroraMocks(ctx.M), '/forecast/history': history, ...extraReplace },
  });
  await openCard(page, cardLabel(ctx.M, day, kind));
  await page.waitForTimeout(4000);
  return page;
}

const tomorrowSunrise = (ctx, opts) => mapOn(ctx, { day: 1, kind: 'sunrise', force: coastTomorrow(ctx.M), ...opts });

const tomorrowSunset = (ctx, opts) => mapOn(ctx, { day: 1, kind: 'sunset', force: coastTomorrowSunset(ctx.M), ...opts });

/** Takes away the map view's margin and rounded corners, so none of the page behind it is in the picture. */
async function fillWindow(page) {
  await page.addStyleTag({ content: '.wf-map-screen-box{margin:0!important;border:0!important;border-radius:0!important}' });
  await page.waitForTimeout(2000);
}

/** Selects a place by its label on the map. */
async function openPlace(page, name) {
  await page.getByTestId('map-label-chip').filter({ hasText: name }).first().click({ force: true });
  await page.waitForTimeout(3000);
}

/** Today's sunset for the Your places line: the two places after Craster Rocks read the same word. */
const SHARED_SUNSET = { 'Craster Rocks': 5, 'Druridge Bay': 4, 'Bamburgh Beach': 4 };

/**
 * A window from its card, with the 5★ place open, at a folding phone's size: today's sunrise (no weather warning) unless
 * another is named. The write-up and the two earlier forecasts are made up to agree with that rating.
 */
async function openPlaceAt(ctx, name, width, height, { day = 0, kind = 'sunrise' } = {}) {
  const summaries = {
    'Coniston Old Man': kind === 'sunrise'
      ? 'Clear horizon at first light with thin high cloud over the fells, so the colour should build. '
        + 'The sky looks likely to warm well before the sun is up and to hold its colour for a while afterwards.'
      : 'Clear western horizon with thin high cloud over the fells, so the colour should build. '
        + 'The sky looks likely to warm well before the sun goes down and to hold its colour for a while afterwards.',
  };
  const rated = (daysAgo, stars) => ({
    at: new Date(Date.parse(ctx.M.NOW) - daysAgo * 86400000).toISOString(), state: 'RATED', stars, tooChangeable: false,
  });
  const history = () => ({
    points: [rated(2, 3), rated(1, 4), rated(0.02, 5)],
    move: { from: 4, to: 5, at: rated(0.02, 5).at, acrossGap: false },
    reason: null,
  });
  const page = await std(ctx, {
    w: width, h: height, briefing: { summaries }, extraReplace: { '/forecast/history': history },
    force: { [`${ctx.M.dayIso(day)}:${kind.toUpperCase()}`]: LAKES_SUNRISE },
  });
  await openCard(page, cardLabel(ctx.M, day, kind));
  await page.waitForTimeout(6000);
  await page.getByTestId('map-label-chip').filter({ hasText: 'Coniston Old Man' }).first().click({ force: true });
  await page.waitForTimeout(3000);
  await ctx.save(page, name, { x: 0, y: 0, width, height });
}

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
      threshold: 'The other 3 runs in this window ranged 3.6–3.9 m.',
      tide: { range: 4.1, delta: 0.6, phase: 'HW' },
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

/** Gives the first tide run in the seeded almanac a plausible, positive `+0.9 m vs avg`, for the shot that opens it. */
function realisticDelta(a) {
  const run = a.entries.find((e) => e.type === 'spring-tide' && e.tide);
  if (run) run.tide = { ...run.tide, delta: 0.9 };
  return a;
}

/** Opens a heat card's map by its accessible name (the card's own button is under a canvas, so it is dispatched). */
async function openCard(page, label) {
  await page.getByTestId('wf-heat-card-button').filter({ hasText: label instanceof RegExp ? new RegExp(`Open ${label.source}`, "i") : `Open ${label}` }).first().dispatchEvent('click');
}
