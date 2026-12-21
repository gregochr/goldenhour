import { useMemo } from 'react';
import { sheetLocationOf, sheetPlanFromOf } from '../utils/shellDerivations.js';
import { buildLocationTypeMap } from '../utils/locationTypes.js';
import {
  buildEclipseIndex, buildScoreIndex, buildSlotIndex, buildTideAlignmentIndex,
} from '../utils/locationSheet.js';
import { buildRegionGlossIndex } from '../utils/regionGloss.js';

/**
 * The location sheet's eight memos, in the order they sat in `WindowFirstShell` (`shell-app-split-plan.md` W5). Memos
 * only: the computations and deps arrays are the shell's own, and the hook is called at the earliest of their old
 * slots, so every input is initialised above it and no memo moves past a reader. `watchlistShown`, the plain
 * expression `detailScoreIndex` reads, moves in beside it (nothing else read it).
 *
 * @param {object} inputs what the memos read
 * @param {?Array} inputs.locations the enabled-locations roster
 * @param {?object} inputs.sheetSpot the open sheet's spot, or null
 * @param {?object} inputs.briefing the served briefing
 * @param {*} inputs.searchSeed Find's seed, null while Find is closed
 * @param {*} inputs.areaSheet the open area sheet, or null
 * @param {object} inputs.favouritesState the favourites hook's state
 * @param {?Array} inputs.scoreRows the raw score rows
 * @param {?Array} inputs.regions the region roster
 * @param {*} inputs.origin the reader's origin
 * @returns {{typesByName: Map, sheetGlossIndex: ?Map, sheetLocation: ?object, slotIndex: ?object,
 *   sheetTideAlignmentIndex: ?object, sheetEclipseIndex: ?object, detailScoreIndex: ?object,
 *   sheetPlanFrom: ?object}} the memos
 */
export default function useLocationSheetIndexes({
  locations, sheetSpot, briefing, searchSeed, areaSheet, favouritesState, scoreRows, regions, origin,
}) {
  /**
   * Location name → its {@code locationType} array, for the sheet's type control.
   *
   * <p>Passed as a lookup rather than folded into every spot descriptor, for the reason the card
   * already gives for {@code scoreIndex}: {@code buildWindowSpots}' join is documented as briefing
   * plus reach, and folding a third source in would rebuild every window's spot array whenever the
   * roster arrived. Only the sheet reads it, and only while a type control is on screen.
   *
   * <p>{@code App} already holds {@code locations} — so this costs no request. The join
   * itself lives in {@code locationTypes.js}, because two copies of a join is how the five copies
   * that module replaced started.
   */
  const typesByName = useMemo(() => buildLocationTypeMap(locations), [locations]);

  /** The callout's own prose fallback, built only while a sheet is open. */
  const sheetGlossIndex = useMemo(
    () => (sheetSpot ? buildRegionGlossIndex(briefing?.days) : null),
    [sheetSpot, briefing?.days],
  );

  /**
   * The roster record behind the open sheet — its subject tags, its Bortle class and its tide
   * preferences (increment §2's meta row, §3's per-row tide sentence).
   *
   * <p>Joined ID-first and NAME-second, the same rule {@code heatSpots}/{@code lookupForWindow}
   * apply throughout, and for the same reason: a location the briefing rates but
   * {@code GET /api/locations} has not published yet (a fresh entry, a poll landing between the two
   * fetches) resolves to nothing — and null is the honest answer there, since the sheet omits the
   * row rather than rendering blanks.
   */
  const sheetLocation = useMemo(() => sheetLocationOf(sheetSpot, locations), [sheetSpot, locations]);
  /**
   * The four-day sheet's two derived inputs, both gated on the sheet being open (P8).
   *
   * <p>Neither is cheap enough to build unconditionally. {@code buildSlotTimeIndex} walks every
   * slot of every event summary of every day — the roster times the rendered windows — and
   * {@code scopeRegions} walks the whole heat catalogue against the reach map. Both rebuild on
   * every poll, and no other surface reads either, so the null-until-open guard is what keeps a
   * reader who never searches for a place from paying for a dialog they never opened.
   *
   * <p>They live in the shell's hook rather than inside the sheet because the sheet is lazy: putting them behind
   * the {@code Suspense} boundary would mean the dialog's first paint waits on a chunk fetch AND
   * then does the walk, which is the one frame a reader is watching.
   */
  const slotIndex = useMemo(
    () => (sheetSpot ? buildSlotIndex(briefing?.days) : null),
    [sheetSpot, briefing?.days],
  );
  /**
   * The tide-fit block's source on this sheet (T5, `docs/engineering/tide-window-plan.md`) — the
   * SAME join `WindowFirstMapPane.jsx`'s own `tideAlignmentIndex` builds for the Map tab's chip and
   * callout, over the SAME `briefing.days`, so a location's tide fact never disagrees between the
   * card that opened this sheet and the sheet itself. Null-until-open, like `slotIndex` beside it:
   * nothing reads this while the sheet is closed, so building it unconditionally would cost every
   * poll a walk of the whole roster for a dialog most polls never open.
   */
  const sheetTideAlignmentIndex = useMemo(
    () => (sheetSpot ? buildTideAlignmentIndex(briefing?.days) : null),
    [sheetSpot, briefing?.days],
  );
  /**
   * The eclipse spot line's source on this sheet (L7, `docs/engineering/lunar-eclipse-plan.md`) —
   * `buildEclipseIndex(briefing.days)`, which the sheet hands to its `DawnRace`, so a location's own moon
   * geometry is read from the served briefing days. Null-until-open, like {@code sheetTideAlignmentIndex}
   * beside it.
   */
  const sheetEclipseIndex = useMemo(
    () => (sheetSpot ? buildEclipseIndex(briefing?.days) : null),
    [sheetSpot, briefing?.days],
  );
  /**
   * The detail surfaces' ratings, built from the RAW rows rather than taken from {@code scoreIndex}.
   *
   * <p>The provider's index is keyed on {@code date|targetType|locationName} alone; this one joins
   * id-first, like every other join in the arm and like {@code buildSlotIndex} beside it. The
   * provider's own note asked for exactly this and named P8 while doing so — the first cut ignored
   * it and an adversarial review caught the consequence: a renamed location timed correctly and
   * rated as unscored, under a heat field that still painted its star.
   */
  // Your places (F4): whether the row at the top of This week holds anything to rate (a Pro reader's list has landed
  // and is not empty; a Lite reader's teaser needs no scores).
  const watchlistShown = favouritesState.status === 'ready'
    && (favouritesState.placeIds.size > 0 || favouritesState.areaIds.size > 0);
  const detailScoreIndex = useMemo(
    // ⚠️ TWO readers since M3, and the gate widened with them: search's location rows print the
    // place's own best window from the same id-first index, so the box and the sheet it opens can
    // never disagree about what a place is rated. Still gated — a reader who opens neither pays
    // nothing, which is the whole point of building it here rather than in the provider.
    // ⚠️ A THIRD reader since F2: the area sheet prints each of its spots' own best window from this index. It stays
    // open after Find has closed (`searchSeed` is null by then), so without it every row read "Not rated".
    // ⚠️ A FOURTH reader since F4: the Coming up watchlist prints each bookmarked place's own best window from it.
    () => ((sheetSpot || searchSeed != null || areaSheet != null || watchlistShown) ? buildScoreIndex(scoreRows) : null),
    [sheetSpot, searchSeed, areaSheet, watchlistShown, scoreRows],
  );
  /**
   * The sheet footer's origin action — this place's own region, and whether it may be planned from.
   *
   * <p>Matched on region NAME, byte-identically and never normalised, because that is the only key
   * the locations payload and the regions payload share ({@code heatSpots.js} records why, and
   * {@code scopeSpots} matches the same way one module over).
   *
   * <p><b>Null when no record is found</b>, which is not the same as "cannot be an origin".
   * {@code originAction}'s three reasons are all statements about a region record — switched off,
   * no base town, already the origin — and offering one for a region the shell has never seen would
   * be a guess printed as a fact. The footer then simply carries no origin action, which is the
   * degrade-is-silence rule the whole arm runs on.
   *
   * <p>Carries the RECORD, not an origin descriptor: {@code setOrigin} takes a region record and
   * folds it through {@code toOrigin} itself, so converting here would be a second conversion able
   * to disagree with the one the provider does.
   */
  const sheetPlanFrom = useMemo(() => sheetPlanFromOf(sheetSpot, regions, origin), [sheetSpot, regions, origin]);
  return {
    typesByName,
    sheetGlossIndex,
    sheetLocation,
    slotIndex,
    sheetTideAlignmentIndex,
    sheetEclipseIndex,
    detailScoreIndex,
    sheetPlanFrom,
  };
}
