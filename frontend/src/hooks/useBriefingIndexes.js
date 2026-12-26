import { useMemo } from 'react';
import { formatTime } from '../utils/briefingDisplay.js';
import {
  buildEclipseIndex, buildScoreIndex, buildSlotIndex, buildTideAlignmentIndex,
} from '../utils/locationSheet.js';
import { buildRegionGlossIndex } from '../utils/mapCallout.js';
import { buildReachVerdictIndex, buildRegionVerdictIndex, buildShapedLeadIndex } from '../utils/mapVerdict.js';
import { buildWindowTideIndex } from '../utils/mapTideFit.js';
import { buildRegionBestIndex } from '../utils/regionsJump.js';

/**
 * The lookups the Map pane builds over the served scores and briefing, each on its own memo so that only the one
 * whose input moved changes identity ({@code MapView} is {@code React.memo}).
 *
 * @param {object} args
 * @param {Array<object>} args.scoreRows the served score rows
 * @param {Array<object>} [args.days] the briefing's days
 * @param {boolean} args.driveLocked whether the reader is drive-locked
 * @param {?object} args.reachLens the Plan bar's reach lens
 * @param {?object} args.reachVerdicts the served per-tier region verdicts
 * @returns {{scoreIndex: *, slotIndex: *, regionGlossIndex: *, regionBestIndex: *, regionVerdictIndex: *,
 *   reachScope: ?object, shapedLeadIndex: *, tideAlignmentIndex: *, eclipseIndex: *, tideByWindow: *}}
 */
export function useBriefingIndexes({
  scoreRows, days, driveLocked, reachLens, reachVerdicts,
}) {
  /**
   * The selection callout's per-location per-window index (map-tab-v2-plan.md §3 P9) — the SAME
   * `scoreRows` `WindowFirstShell.jsx` builds its own `buildScoreIndex` from, so the callout
   * can never disagree with the screen about what a location was rated. Built unconditionally rather than gated behind "is
   * anything selected" (the way `WindowFirstShell`'s own `detailScoreIndex` is) — this pane's own
   * `scoreRows` already changes only on the briefing's own beat, not per render, so there is no
   * per-keystroke cost to guard against here the way there is behind a dialog's open state.
   */
  const scoreIndex = useMemo(() => buildScoreIndex(scoreRows), [scoreRows]);
  /**
   * The briefing slot index — the callout's fallback source for a slot's own served
   * {@code displayVerdict} where the scores endpoint has no row (unrated-verdict-plan.md U2, Codex
   * review of #1140, round 2).
   */
  const slotIndex = useMemo(() => buildSlotIndex(days), [days]);
  /** The reason prose's region-gloss fallback (map-tab-v2-plan.md §3 P9). */
  const regionGlossIndex = useMemo(() => buildRegionGlossIndex(days), [days]);
  /**
   * The Regions jump list's per-window "best score" join (map-tab-v2-plan.md §3 P11) — the served
   * {@code BriefingRegion.bestRating}, name-keyed exactly like {@code regionGlossIndex} above, built
   * from the SAME {@code days} (the briefing's) so a jump row's swatch can never disagree with the region
   * gloss or the grid cell about which briefing build it is reading.
   */
  const regionBestIndex = useMemo(() => buildRegionBestIndex(days), [days]);
  /**
   * The window verdict's per-region source (map-landing-plan.md §3 L1) — each eligible region's
   * served record, name-keyed exactly like the two indexes above and built from the SAME
   * {@code days} (the briefing's), so the pill's verdict, the jump row's swatch and the region gloss can
   * never disagree about which briefing build they are reading.
   *
   * <p>It is the whole record rather than a projection, and it is folded over
   * {@code eligibleRegions} — see {@code utils/mapVerdict.js} for both reasons. The SCOPE is not
   * applied here: {@code MapView} owns the "My area / Everywhere" segment, so it narrows this index
   * against the pool of {@code utils/mapScopeCounts.js} at read time.
   */
  const regionVerdictIndex = useMemo(
    () => buildRegionVerdictIndex(days), [days],
  );
  /**
   * The active drive tier's served per-region verdicts, for the pill (reach-scoped-card-plan R3, D9), or null.
   *
   * <p>Held only when it can be true, the same conjunction the Plan cards use: a finite tier, a matching answer for
   * it (Pro or Admin, measured, not shaped, version-matched: {@code reachVerdicts} is null otherwise) and a reader
   * who is not drive-locked. Null leaves the Map's verdict exactly as it was. The tier is the Plan bar's own
   * ({@code reachLens}); a tier tap is a lookup in what is held and never a request.
   */
  const reachTierMinutes = !driveLocked && reachVerdicts ? (reachLens?.tier?.limitMinutes ?? null) : null;
  const reachScope = useMemo(() => {
    const windows = reachTierMinutes != null ? reachVerdicts?.[String(reachTierMinutes)] : null;
    if (!Array.isArray(windows)) return null;
    return { tierMinutes: reachTierMinutes, ...buildReachVerdictIndex(windows) };
  }, [reachTierMinutes, reachVerdicts]);
  /**
   * The served lead region of each window, for a body the server shaped by the reader's picks (S5a):
   * a shaped region carries no mean for the pill's pick to rank by, so the server names the lead by
   * verdict tier. Empty for everyone else. Built from the SAME `briefing.days` as the index above.
   */
  const shapedLeadIndex = useMemo(
    () => buildShapedLeadIndex(days), [days],
  );
  /**
   * The map tab's tide-alignment glyph/tiebreaker/tooltip/callout-row source (bundle rev 2) —
   * built from the SAME {@code days} (the briefing's) the two indexes above read, so a chip's glyph can
   * never disagree with the selection callout's own row about whether this window's water lands
   * on the light.
   */
  const tideAlignmentIndex = useMemo(
    () => buildTideAlignmentIndex(days), [days],
  );
  /**
   * The map callout's per-location eclipse sight (L7, `docs/engineering/lunar-eclipse-plan.md`
   * §3 L7) — the `buildEclipseIndex` join over
   * {@code days} (the briefing's), so the card can never disagree with the screen about one location's own moon geometry for one window.
   */
  const eclipseIndex = useMemo(
    () => buildEclipseIndex(days), [days],
  );

  // The briefing's served tide for every window it carries (rendered or not), with its event time.
  const tideByWindow = useMemo(
    () => buildWindowTideIndex(days, formatTime), [days],
  );

  return {
    scoreIndex,
    slotIndex,
    regionGlossIndex,
    regionBestIndex,
    regionVerdictIndex,
    reachScope,
    shapedLeadIndex,
    tideAlignmentIndex,
    eclipseIndex,
    tideByWindow,
  };
}
