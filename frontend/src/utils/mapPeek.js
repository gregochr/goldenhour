import { EVENT_KIND } from './mapEvents.js';

/**
 * The Map tab's phone peek sheet — pure logic only (map-mobile-sheet-plan.md §3 M2 task 3, §3 M3
 * task 4, `docs/design/map-mobile-sheet/README.md` "Peek sheet").
 *
 * <p>Everything here is a filter/map/select over already-served facts (CLAUDE.md's Backend-heavy
 * bullet, §4 #11 of the plan) — never a derived verdict, level or fit. `otherWindow` scans the
 * pill's own roster and the pill's own verdicts; it computes nothing about either. `tideSummary`
 * joins two already-served words (the tide `state`, and — only for `MID` — its `direction`) with a
 * client-tallied dimmed count that is itself already the strip's own licensed tally
 * (`mapTideFit.stripModel.dimmed.length`, CLAUDE.md's Backend-heavy Map-tab class, §1 #12) — never a
 * height, a threshold or a level it decides for itself.
 */

/** `{High|Mid|Low}` — the same three-way vocabulary `windowFirstRows.js#STATE_WORD` states in full
 *  sentences ("high water"/"mid tide"/"low water"), shortened to the peek button's single word
 *  (design README "Peek row" table: `{High|Mid|Low}`, not the sentence-form phrase the strip/section
 *  print elsewhere on the same screen — the button's own space is one line, 12.5px). A second,
 *  narrower vocabulary rather than a substring of `STATE_WORD`'s own values, because "high water"
 *  has no clean single-word prefix that isn't itself a different word ("high"). */
const TIDE_STATE_LABEL = { HIGH: 'High', MID: 'Mid', LOW: 'Low' };

/**
 * The "Other windows" peek button's value — the first row after the ACTIVE one whose tier is not
 * `STAND_DOWN`, wrapping past the end of the list back to the rows before the active one, and
 * falling back to the very next row (whatever its tier) when every other row is `STAND_DOWN`.
 *
 * <p>Forward-first, not the prototype's `find(...) ?? o[0]` verbatim — that scanned the WHOLE list
 * from index 0, which could return the active row's OWN neighbour-before-it while skipping a
 * nearer non-Poor row after it. Scanning from the row after `activeIndex` is what makes the value
 * name what the `›` stepper actually reaches next.
 *
 * <p>⚠️ An {@code UNRATED} row (unrated-verdict-plan.md U2) is NOT {@code STAND_DOWN}, so it passes
 * the filter and can be named: the weather did not rule it out, and the cell prints its own
 * "Too few rated" word, so the reader is told what they are being pointed at.
 *
 * <p>Night rows are eligible — they carry no verdict at all (`verdicts` is built only for solar
 * rows, `utils/mapVerdict.js#buildEvVerdicts`), so a missing entry reads as "not `STAND_DOWN`" and
 * passes the filter exactly like an unscored solar row does. The caller renders a night row's cell
 * differently (the best place's own mark and word rather than a window verdict — the design's own §4 #3 rule), but
 * this function does not need to know that: it only picks the row.
 *
 * @param {Array<{id: string, kind: string}>} events the EV list (`utils/mapEvents.js`'s rows)
 * @param {number} activeIndex index of the window currently on screen; -1 when nothing matches
 * @param {?Map<string, {tier: string}>} verdicts row id → verdict, solar rows only
 * @returns {?object} the chosen row, or null when there is no other window to name
 */
export function otherWindow(events, activeIndex, verdicts) {
  const list = Array.isArray(events) ? events : [];
  const n = list.length;
  if (n < 2) return null;
  // Normalise an out-of-range/-1 index rather than special-casing it: treating it as "the row
  // before index 0" makes the forward scan start at index 0, which is the only sane reading of
  // "next" when nothing on screen matches the roster at all.
  const active = ((activeIndex % n) + n) % n;
  const tierOf = (row) => verdicts?.get(row.id)?.tier ?? null;
  // The daylight High-water row is not a light window, so it is never named as the "other window".
  const nameable = (row) => !row.past && row.kind !== EVENT_KIND.HW;
  // ⚠️ A PAST row (outcome-rating-plan.md §2 #2) is never named, in the scan or the fallback: the
  // summary points at a window the reader can still plan for, and a window that has gone is neither
  // an alternative nor, with no verdict (`tierOf` reads null), anything the all-Poor test could
  // rule out. Without the skip every past row passed the `!== 'STAND_DOWN'` test and led the wrap.
  for (let step = 1; step < n; step += 1) {
    const idx = (active + step) % n;
    if (nameable(list[idx]) && tierOf(list[idx]) !== 'STAND_DOWN') return list[idx];
  }
  // Every OTHER live row is STAND_DOWN — the all-Poor fallback: the very next row that has not gone,
  // whatever its tier. Null when every other row is past.
  for (let step = 1; step < n; step += 1) {
    const idx = (active + step) % n;
    if (nameable(list[idx])) return list[idx];
  }
  return null;
}

/** Whether `row` is a night row (astro or aurora) — the peek's own "no verdict, show the best
 * place's rating instead" branch, keyed by KIND rather than by a `windowVerdict` miss (the same rule
 * `utils/mapVerdict.js#buildEvVerdicts` states for itself). */
export function isNightRow(row) {
  // The daylight High-water row is neither a solar window nor a night: it takes the neutral cell.
  return row?.kind !== EVENT_KIND.SOLAR && row?.kind !== EVENT_KIND.HW;
}

/**
 * The Tide peek button's own value line (map-mobile-sheet-plan.md §3 M3 task 4): the served tide
 * state as one word, an arrow ONLY when the state is `MID` (a rising or falling mid-tide is the one
 * state where "which way" changes what a reader does — a HIGH or LOW tide is a peak, not a trend, so
 * neither carries an arrow, mirroring `TideWave`'s own "arrow only when there is a shortfall
 * direction to draw" rule one level up), and the strip's own count of misses (`· N off`), omitted entirely
 * at zero rather than printed as "· 0 off" (a count of nothing is not a fact worth stating on an
 * 11.5px line).
 *
 * @param {?{state: ?('HIGH'|'MID'|'LOW'), direction: ?('RISING'|'FALLING')}} tide the window's own
 *   served tide rollup — the SAME shape `MapTideStrip`/`MapPeekTideSection` already read
 * @param {number} [dimmedCount=0] `mapTideFit.stripModel(...).dimmed.length` — the strip's own
 *   licensed tally, never re-counted here
 * @returns {?string} null when there is no served tide state at all (the caller should not have
 *   mounted the button in that case — `stripModel.visible` already gates it)
 */
export function tideSummary(tide, dimmedCount = 0) {
  const label = TIDE_STATE_LABEL[tide?.state];
  if (!label) return null;
  const arrow = tide.state === 'MID'
    ? (tide.direction === 'RISING' ? ' ↑' : tide.direction === 'FALLING' ? ' ↓' : '')
    : '';
  const dim = dimmedCount > 0 ? ` · ${dimmedCount} off` : '';
  return `${label}${arrow}${dim}`;
}

/**
 * The Auto/Always/Off tide-visibility rule (map-mobile-sheet-plan.md §3 M5 task 1) — the ONE gate
 * every phone tide cue keys off (through the single `tideTier` null at the spot-build site,
 * `MapView.jsx` §1 #6; never a flag threaded to `MapLabels` or the tooltips).
 *
 * <p>The three prerequisites are separate BOOLEAN inputs, never folded into
 * {@code mapTideFit.stripModel(...).visible}: that flag is false both for "no coast in view" and
 * for "night row / no served tide", and Always must ignore the first while still respecting the
 * second (a Codex finding on the plan's M0). `hasCoastalInView` must already be a boolean
 * (`mapTideFit.coastalInView(spots, bounds).length > 0`) by the time it reaches here — the helper
 * returns the filtered ARRAY, and an empty array is truthy, so passing it straight through would
 * keep the tide on after a pan inland.
 *
 * <p>Pure and exhaustively tested: three modes × {@code tideAvailable} × {@code hasCoastalInView}
 * × every {@code tier} value (`WORTH_IT`/`MAYBE`/`STAND_DOWN`/`AWAITING`/null).
 *
 * @param {object} args
 * @param {'auto'|'always'|'off'} args.mode the reader's saved (or default) tide mode
 *   (`useReaderSettings#mapTideMode`, `'auto'` when never chosen)
 * @param {boolean} args.tideAvailable `row.kind === 'solar' && row.tide != null` — a night row or a
 *   solar row with no served tide state at all
 * @param {boolean} args.hasCoastalInView a named coastal spot sits inside the padded viewport RIGHT
 *   NOW (`mapTideFit.coastalInView(...).length > 0`) — Always ignores this, Auto requires it
 * @param {?string} args.tier the active window's own served verdict tier
 *   (`verdicts.get(activeRow.id)?.tier`) — `null`/`AWAITING`/`UNRATED` reads as "not Maybe or better"
 *   (D-6; UNRATED per unrated-verdict-plan.md U2): unscored, or too thinly rated to call, is not a
 *   positive test passing — the test names WORTH_IT and MAYBE explicitly, so no other value can pass
 * @returns {boolean}
 */
export function tideVisible({ mode, tideAvailable, hasCoastalInView, tier }) {
  if (mode === 'off') return false;
  if (mode === 'always') return Boolean(tideAvailable);
  // 'auto' (and any other/unset value — the hook's own default is 'auto' for a never-chosen mode)
  return Boolean(tideAvailable) && Boolean(hasCoastalInView)
    && (tier === 'WORTH_IT' || tier === 'MAYBE');
}
