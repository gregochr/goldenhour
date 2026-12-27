import { useState } from 'react';
import { latLngBounds } from '../utils/heatGeometry.js';
import { EMPTY_POINTS } from '../utils/mapViewModel.js';

/**
 * What the reset row calls its landing while a shaped body's own scope segment is pressed: that frame outranks the
 * area (`utils/mapFrame.js`) and a jump's reset leaves it, so the segment's word is the true one.
 *
 * @returns {?string} the segment's word, or null when no segment frame is in force
 */
function picksLandingName(heat, picksView) {
  if (!heat?.allowedBounds) return null;
  if (picksView === 'picks') return 'Your sub-regions';
  return picksView === 'all' && heat.catalogueBounds ? 'Everywhere' : null;
}

/**
 * The map's scope and its camera overrides: the planning area or Everywhere, a shaped body's sub-region frame, a
 * standing region or area jump, and the actions that move between them. The frame these add up to is built in
 * `utils/mapFrame.js`; `useMapCamera` holds the nonces.
 *
 * <p>The actions are plain functions, new on every render, and not memoised on purpose: `MapView`'s door effect (keyed
 * on the handoff's nonce) and its Find effect (keyed on `[findPick?.nonce, paneVisible]`) read whatever the render that
 * registered them closed over.
 *
 * @param {object} args
 * @param {object} [args.heat] the pane's heat input
 * @param {function} args.bumpHeatFit `useMapCamera`'s refit
 * @param {function} args.nextJumpFitNonce `useMapCamera`'s jump nonce
 * @param {function} args.setOpenMapMenu closes the jump menu
 * @returns {object} the three states with their setters, the actions, and the reset row's label
 */
export function useMapScope({ heat, bumpHeatFit, nextJumpFitNonce, setOpenMapMenu }) {
  /**
   * The Map tab's heat control.
   *
   * <p>Local to this mount, so the Plan tab's open row and this tab cannot pull each other around: plan §4.5 keeps the
   * two tabs' questions separate — time there, space here. `heatArea` frames and filters to the planning area, which is
   * the state a reader arrives in — you do not open on the whole of Britain.
   */
  const [heatArea, setHeatArea] = useState(true);
  /**
   * The scope segment of a SHAPED body (sub-regions S5a-2): which frame the camera was last asked for, 'picks'
   * (the allowed places' box) or 'all' (the roster's). Null until the reader presses it, so the camera opens on
   * exactly the frame it always did (a press also drops a standing jump, {@link dropRegionJump}). <b>Camera only</b>: only `heatBounds` and the segment's own pressed state
   * (`picksScope.view`, `utils/mapBarProps.js`) read it, so it moves no count, no pool and not `heatArea`.
   */
  const [picksView, setPicksView] = useState(null);
  /**
   * The Regions jump list's own camera target (map-tab-v2-plan.md §3 P11) — an OVERRIDE of the
   * ordinary `heatArea`-derived bounds (`utils/mapFrame.js`), not a second `HeatBoundsController`.
   *
   * <p>Selecting a jump row fits a THIRD box `HeatBoundsController` was never built to hold: neither
   * `heat.areaBounds` nor `heat.catalogueBounds`, but one region's own. Feeding it a second,
   * independently-nonce'd controller instance risked a genuine race — jumping outside "My area" ALSO
   * flips `heatArea`, which changes the ORDINARY `heatBounds` value (`utils/mapFrame.js`) and would re-arm THAT
   * controller in the very same commit, so two `fitBounds` calls would compete over one frame with
   * nothing but React's internal effect order deciding which one the reader actually sees. An
   * override sidesteps the race outright: the one controller is handed one `bounds` prop, and while
   * this is non-null it wins unconditionally. `FiltersPopover`'s own "My area"/"Everywhere"
   * segment (`onSelectScope`, in `utils/mapBarProps.js`) clears it on every press of its own, so a stale jump can never
   * survive the reader's own later choice to reframe by scope.
   *
   * <p>{@link clearRegionJump} is the OTHER place that clears it — the Regions list's own way back,
   * added because the scope segment and `⌂` were the only two and neither is dependably on a phone
   * (see that function, and `RegionsJump`'s class doc, for the whole finding). It carries
   * {@code restoreArea}, which the scope segment needs no equivalent of: a press THERE is the
   * reader choosing a scope outright, where a press on the reset row is undoing one the map
   * changed on their behalf.
   */
  const [jumpFitOverride, setJumpFitOverride] = useState(null);
  /** Counts the jumps dropped with the camera left where it is; `HeatBoundsController` adopts that frame unfitted. */
  const [keepViewMark, setKeepViewMark] = useState(0);

  /** Drops a standing jump and gives back the scope it widened, so the next one does not read that as a choice. */
  function dropRegionJump() {
    if (jumpFitOverride?.restoreArea) setHeatArea(true);
    setJumpFitOverride(null);
  }

  /** {@link dropRegionJump} for a door that frames for itself (or needs no move): no refit of the scope's box. */
  function dropRegionJumpInPlace() {
    if (jumpFitOverride) setKeepViewMark((mark) => mark + 1);
    dropRegionJump();
  }

  /**
   * Resets scope to My area and refits — `FiltersPopover`'s own "My area" segment button AND
   * `CentreOnHomeControl`'s `⌂` (map-tab-v2-plan.md §3 P11's reconciliation, see that component's
   * own doc) both go through this ONE function, so the two can never disagree about what "reset
   * scope" means. Clears any standing jump override first: a stale region fit must not survive a
   * reader's own, later choice to reframe by scope.
   */
  function resetToMyArea(byReader = true) {
    setJumpFitOverride(null);
    setPicksView(null);
    setHeatArea(true);
    bumpHeatFit(byReader);
  }

  /**
   * Selecting a jump row (README §2: "Selecting a row fits the map to that region's bounds.
   * If the region lies outside 'My area', it switches scope to Whole catalogue automatically" —
   * "a jump is honest; a no-op is not"). `heat.areaSpots` is read directly for the "is this region
   * in scope" test rather than re-derived from `planningArea.areaRegions`: it already reflects
   * whichever scope is actually in force — the home planning area, or a single away region — so a
   * second computation could only ever disagree with the one the camera and the filters already
   * agree on.
   *
   * <p><b>The panel closes on selection — the bundle is silent on this, so the choice is stated
   * here rather than left to look accidental.</b> A jump is a COMPLETED navigation: the reader named
   * a destination and the camera has already moved there, so a panel left open afterward would sit
   * directly over the very ground they just asked to see. That is a different question from
   * `FiltersPopover`'s own rows, which rightly stay open on every press — a filter is a STANDING
   * choice the reader is still composing, one control at a time, and closing it on the first press
   * would make every subsequent one a fresh re-open (adversarial review + live browser finding,
   * map-tab-v2-plan.md §3 P11).
   */
  function jumpToRegion(regionName, readerPick = true) {
    const spots = heat?.spots || EMPTY_POINTS;
    const regionSpots = spots.filter((s) => s?.regionName === regionName);
    if (regionSpots.length === 0) return;
    const inArea = (heat?.areaSpots || EMPTY_POINTS).some((s) => s?.regionName === regionName);
    fitToSpots(regionSpots, regionName, inArea, readerPick);
  }

  /**
   * The frame half of a jump, shared by a region ({@link jumpToRegion}) and by an area picked in Find
   * ({@code findPick.kind === 'area'}, which passes {@code regionName: null}): fits the camera to the spots, widens the
   * scope to Everywhere when they lie outside the area in force, and records what it changed so the reset can undo it.
   *
   * @param {Array}   regionSpots the heat spots to frame (non-empty)
   * @param {?string} regionName  the region framed, or null for an area (the breadcrumb's region clause reads it)
   * @param {boolean} inArea      whether they already lie inside the scope in force
   * @param {boolean} [readerPick]  false for a door's jump, or one that comes with a newly selected place
   */
  function fitToSpots(regionSpots, regionName, inArea, readerPick = true) {
    // The scope this jump CHANGED, so `clearRegionJump` below can undo the whole of it. Carried
    // FORWARD across a second jump rather than re-derived there: the flip happens once, on the
    // first region outside the area, and `heatArea` is already false by the time the next row is
    // picked — so a fresh derivation would read "changed nothing" and strand the reader at
    // Everywhere after pressing a control whose only stated job is to undo a jump.
    let restoreArea = jumpFitOverride?.restoreArea ?? null;
    if (heatArea && !inArea) {
      setHeatArea(false);
      restoreArea = true;
    }
    setJumpFitOverride({
      bounds: latLngBounds(regionSpots, 0.06),
      nonce: nextJumpFitNonce(),
      restoreArea,
      // The reader's own region or area pick: the selected place is not panned back into view after it.
      readerPick,
      // The door breadcrumb's region clause (D2, plan-to-map-doors-plan.md §3 D2 task 3, §5
      // rule 3) reads THIS field to answer "is the carried region's jump still the scope in
      // force" — `jumpFitOverride` otherwise carries only bounds and a fit nonce, neither of
      // which names WHICH region is framed, so a stale carried-region clause could not tell a
      // fresh jump to a DIFFERENT region apart from the one a door actually landed on.
      regionName,
    });
    // Closes the jump menu — see this function's own doc for why a jump closes where a filter row
    // would not.
    setOpenMapMenu(null);
  }

  /**
   * What the reset row SAYS, and — separately — what its press DOES. ⚠️ **Two expressions on
   * purpose, and collapsing them onto one is a regression that has already been made once here.**
   *
   * <p>They share the `restoreArea ?? heatArea` core and differ only in their gate, because they
   * answer different questions. The LABEL asks "is there a narrowing area frame worth naming" —
   * `heat.hasHome`, which is exactly that (`WindowFirstMapPane`: a home or an origin, AND a frame
   * that is non-empty AND smaller than the catalogue). With no postcode `areaSpots` IS the whole
   * catalogue, so "My area" would name a filter that is not running; the row says Everywhere, which
   * is what the reader is looking at.
   *
   * <p>The PRESS asks a narrower question — "does the scope I would restore have a box to fit" —
   * and must NOT read `hasHome`. `heatArea` is not only a camera input, it is the tab's scope
   * state: gating the press on `hasHome` writes `false` for a no-postcode reader whose jump never
   * touched scope, and that write is **sticky** (the scope segment is withheld without a home,
   * `⌂` is inert without one and hidden on the phone, and a further jump-and-reset repeats it), so
   * the counts footer starts asserting *"Everywhere — including regions beyond your usual drive"*
   * to somebody with no measured drive at all — the reach-honesty rule CLAUDE.md states as "none
   * of them may say 'within reach' unless a drive time exists to have gated on". Found by
   * adversarial review, against the one-expression version.
   *
   * <p>`areaBounds` is the right gate for the press because it is null in precisely the case the
   * camera cannot honour — an away origin whose region contributes no heat spots leaves `areaSpots`
   * empty, so restoring that scope would promise a move to a box that does not exist. Everywhere is
   * the honest landing there, and the label already says so.
   */
  const jumpResetArea = Boolean(heat?.hasHome) && (jumpFitOverride?.restoreArea ?? heatArea);
  const jumpResetLabel = picksLandingName(heat, picksView)
    ?? (jumpResetArea ? (heat?.areaLabel || 'My area') : 'Everywhere');
  const jumpResetScope = Boolean(heat?.areaBounds) && (jumpFitOverride?.restoreArea ?? heatArea);

  /**
   * The Regions list's own way back (`RegionsJump`'s `onReset`) — clears a standing jump and refits
   * to {@link jumpResetScope}, the exact inverse of {@link jumpToRegion} above.
   *
   * <p><b>Not {@code resetToMyArea}</b>, though that is what `⌂` and the scope segment call. A
   * reader who had deliberately chosen Everywhere BEFORE jumping must not be snapped to My area by
   * a press that asked to undo one region's framing — that is a scope decision they made and this
   * control never carried. Where the jump DID flip scope ({@code restoreArea}, set above),
   * restoring it is the rest of the same undo rather than a second choice.
   *
   * <p>⚠️ {@code setHeatArea} therefore runs on every press but is a **no-op wherever the jump
   * changed nothing** — {@code jumpResetScope} falls through to the current {@code heatArea} in
   * that case. It reads that value and never {@code jumpResetArea}; see the pair's own doc for why
   * writing scope through the LABEL's gate is a regression rather than a simplification.
   *
   * <p>⚠️ The nonce bump is belt-and-braces, and saying otherwise would be wrong: clearing the
   * override already changes `heatBounds` from the region's box to the `heatArea`-derived one, and
   * `HeatBoundsController` keys on `${nonce}|${JSON.stringify(bounds)}`, so the BOUNDS half re-arms
   * it on every path a test can reach. What the bump covers is the pair no test constructs — a
   * `jumpFitSeq` that happens to equal `heatFitNonce` while the region's padded box deep-equals the
   * fallback box — and it keeps this function's shape identical to `resetToMyArea`'s, which is the
   * more useful property.
   */
  function clearRegionJump() {
    setJumpFitOverride(null);
    setHeatArea(jumpResetScope);
    bumpHeatFit();
    setOpenMapMenu(null);
  }

  return {
    heatArea, setHeatArea, picksView, setPicksView, jumpFitOverride, setJumpFitOverride,
    resetToMyArea, jumpToRegion, fitToSpots, clearRegionJump, jumpResetLabel,
    dropRegionJump, dropRegionJumpInPlace, keepViewMark,
  };
}
