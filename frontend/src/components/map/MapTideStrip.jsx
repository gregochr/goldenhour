import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import GuideLink from '../guide/GuideLink.jsx';
import Chevron from '../shared/Chevron.jsx';
import { sentenceStart } from '../../utils/sentenceStart.js';
import {
  TIDE_KICKER_TEXT, footerModel, hasTideCurve, nextFitCopy, statePhrase, headerMeta,
  resolveStripProps, stripIsDrawn, teaserIsShown, curvePaths, hasNightPositions, isDotPlaceable,
} from './mapTideStripModel.js';
import {
  TideBands, TideSvg, TideSunLabels, TideExtremes, TideLightDot, LockedTideRow, CollapsedTideRow,
} from './MapTideStripParts.jsx';

export {
  TY, footerModel, hasTideCurve, nextFitCopy, statePhrase, TIDE_KICKER_TEXT,
} from './mapTideStripModel.js';
export { LockedTideSpark } from './MapTideStripParts.jsx';

/**
 * The Map tab's tide strip (`docs/engineering/tide-window-plan.md` T6,
 * `docs/design/tide-window/README.md` §2). Draws the day's tide curve with HIGH/MID/LOW ruled
 * across it, night shaded, sunrise and sunset marked, the light on the curve with its height, and a
 * footer naming what is dimmed on the map and when it comes good.
 *
 * <p><b>Renders {@code null} unless {@code model.visible}</b> (§5 #7: solar row ∧ served window
 * tide ∧ ≥ 1 coastal spot in the padded viewport) — not a mode, no toggle, the only control is
 * collapse. `MapView` mounts this unconditionally as the last child of `.wf-map-chrome-bl` so the
 * legend chip and the viewline-upsell chip clear it by flex order (§4 #6, §1 #8). The bottom-centre
 * counts footer clears it by `MapView`'s own measurement (`footerLift`), fed by this component's
 * `onHeightChange`; there is no CSS custom property or tab-root class for it any more.
 *
 * <p><b>Every string is server-formatted</b> (§5 #5) except the footer's own count sentence, which
 * is the client's licensed tally over served facts (§1 #12) — {@link footerModel} and
 * {@link nextFitCopy} below build ONLY that sentence and the jump's day/event words
 * ({@code dayLabel}/{@link eventWord}, both already served or already a pure vocabulary lookup);
 * every clock time, height and offset comes off {@code tide} verbatim.
 *
 * <p><b>The whole chart is `aria-hidden`.</b> The header's kicker/state/meta line, the footer
 * sentence and the collapsed row are the entire accessible answer — nothing the SVG draws, INCLUDING
 * the sunrise/sunset/extrema/height labels drawn as HTML overlays beside it, may be the only
 * statement of a fact (design §2's own rule) — so the hiding is on the chart's whole wrapping `div`,
 * not merely the `<svg>` inside it (adversarial review, accessibility lens).
 *
 * <p>Root carries {@code role="group" aria-label="Tide"} so a screen reader can jump to it as one
 * unit (the same landmark treatment {@code MapCallout}/{@code MapLegendPanel} give their own
 * floating panels) and {@code tabIndex={-1}}, used only to receive focus programmatically after the
 * next-fit jump — never part of the tab order on its own.
 *
 * <h2>The header/chart/footer split (map-mobile-sheet-plan.md §3 M3 task 1)</h2>
 *
 * <p>{@link TideStripHeader}, {@link TideDayChart} and {@link TideStripFooter} are exported so the
 * phone peek sheet's Tide section (`MapPeekTideSection.jsx`) can reuse the chart and the footer
 * without a second copy of either — the section builds its OWN header line (a different layout the
 * design spec itself gives different copy, `docs/design/map-mobile-sheet/README.md` "Section:
 * Tide"), but the chart and the footer are the identical served facts read the identical way, so
 * duplicating either would be a second place a served string could drift from this one. This
 * component still composes all three unchanged — a pinned {@code outerHTML} test in
 * `MapTideStrip.test.jsx` proved the split changed nothing about what the desktop strip renders; the
 * one-off pin was deleted at M6 once that was proven (map-mobile-sheet-plan.md §3 M6 task 2).
 */

/**
 * The strip's own header — kicker, state/direction phrase, the height/anomaly/attribution meta
 * clause, and the collapse toggle. Exported (map-mobile-sheet-plan.md §3 M3 task 1) though it has
 * only one caller today ({@link MapTideStrip} itself) — the phone Tide section builds its own
 * header layout with different copy (`docs/design/map-mobile-sheet/README.md` "Section: Tide"), so
 * this is split out for the same reason {@link TideDayChart}/{@link TideStripFooter} are: one
 * subtree, one owner, proven by the now-deleted M3 one-off `outerHTML` test.
 *
 * @param {object} props
 * @param {?object} props.tide `BriefingWindowTide`-shaped
 * @param {?Function} props.onToggleCollapse
 */
export function TideStripHeader({ tide, onToggleCollapse = undefined }) {
  return (
    <div className="wf-tide-strip-header" data-testid="wf-tide-strip-header">
      <span className="wf-tide-strip-kicker">{TIDE_KICKER_TEXT}</span>
      <span className="wf-tide-strip-state" data-testid="wf-tide-strip-state">
        {sentenceStart(statePhrase(tide))}
      </span>
      {headerMeta(tide) && <span className="wf-tide-strip-meta">{headerMeta(tide)}</span>}
      <GuideLink section="mapTide" label="How the tide panel works" />
      <button
        type="button"
        className="wf-tide-strip-toggle"
        data-testid="wf-tide-strip-toggle"
        onClick={onToggleCollapse}
        aria-label="Tide"
        aria-expanded
      >
        <Chevron open docked="bottom" />
      </button>
    </div>
  );
}

TideStripHeader.propTypes = {
  tide: PropTypes.object,
  onToggleCollapse: PropTypes.func,
};

/**
 * The day's tide curve — bands, the `aria-hidden` chart (night shading, dashed HIGH/MID/LOW rules,
 * the served curve, the sunrise/sunset verticals and labels, the served extremes, the light dot and
 * its height) and the hour axis. Exactly the strip's own `.wf-tide-strip-body` subtree
 * (map-mobile-sheet-plan.md §3 M3 task 1), reused unchanged by the desktop/tablet strip (`tall`
 * omitted, so `vbHeight` is 32 — algebraically identical to the pre-split literal, §3 M3 task 2's
 * own doc on {@link yForAt}) and by the phone Tide section's taller projection (`tall`, `vbHeight`
 * 92) of the SAME served `tide.curve`/extremes — no cosine, no re-derived level, no new threshold
 * (§4 #6: "the curve, bands, night shading and marker are the strip's").
 *
 * @param {object} props
 * @param {?object} props.tide `BriefingWindowTide`-shaped
 * @param {?string} props.sunriseTime the served clock time for the sibling sunrise row
 * @param {?string} props.sunsetTime the served clock time for the sibling sunset row
 * @param {boolean} [props.tall=false] the Tide section's taller viewBox (§3 M3 task 2)
 */
export function TideDayChart({
  tide, sunriseTime = null, sunsetTime = null, tall = false,
}) {
  const vbHeight = tall ? 92 : 32;
  // No curve, no chart: an empty frame with bands and an axis would read as a flat tide.
  if (!hasTideCurve(tide)) return null;
  const { path, areaPath } = curvePaths(tide.curve, vbHeight);
  const hasNight = hasNightPositions(tide);

  return (
    <div className={`wf-tide-strip-body${tall ? ' wf-tide-strip-body-tall' : ''}`}>
      <TideBands tide={tide} />
      {/* `aria-hidden` on the WHOLE overlay, not only the `<svg>` — the sunrise/sunset, extrema
          and light-height labels below are real HTML text siblings of the svg, and "the whole
          chart is aria-hidden" (design §2, this file's own header doc) means them too. Left off
          the svg alone, a screen reader landing on this block by linear/browse-mode navigation
          would read disconnected fragments ("↑ 05:44", "HW 08:47", "2.6 m") with none of the
          sentence structure the header/footer already state them in (adversarial review). */}
      <div className="wf-tide-strip-chart" aria-hidden="true" data-testid="wf-tide-strip-chart">
        <TideSvg
          tide={tide} hasNight={hasNight} path={path} areaPath={areaPath} vbHeight={vbHeight}
        />
        <TideSunLabels
          tide={tide} hasNight={hasNight} sunriseTime={sunriseTime} sunsetTime={sunsetTime}
        />
        <TideExtremes extremes={tide.extremes ?? []} />
        {isDotPlaceable(tide) && <TideLightDot tide={tide} />}
      </div>
      <div className="wf-tide-strip-axis" aria-hidden="true">
        <span>00</span><span>06</span><span>12</span><span>18</span><span>24</span>
      </div>
    </div>
  );
}

TideDayChart.propTypes = {
  tide: PropTypes.object,
  sunriseTime: PropTypes.string,
  sunsetTime: PropTypes.string,
  tall: PropTypes.bool,
};

/**
 * The footer — the leading count/want sentence ({@link footerModel}) and the right-aligned next-fit
 * jump or denial ({@link nextFitCopy}). Exported (map-mobile-sheet-plan.md §3 M3 task 1) so the
 * phone Tide section reuses the identical sentence and the identical jump behaviour, rather than a
 * second render of the same two pure functions with its own focus-after-jump wiring.
 *
 * <p>{@code focusAfterJump} generalises the strip's own "focus a stable target so the jump never
 * drops focus to `<body>`" rule (see the class doc) to a CALLER-OWNED target: the strip focuses its
 * own root ({@link MapTideStrip}'s `focusStrip`), while the Tide section focuses the sheet's Tide
 * peek button instead, since the section has no root of its own worth returning to
 * (`MapPeekTideSection.jsx`, §3 M3 task 3's own "stable focus target" requirement).
 *
 * <p>⚠️ <b>Called BEFORE {@code onSelectEv}, not after</b> (map-mobile-sheet-plan.md §3 M3 task 3 —
 * a deliberate reordering from this function's own pre-split shape, which called `onSelectEv` first
 * for the desktop strip's `focusStrip`; that STILL leaves the same element focused once React
 * flushes, since both calls run inside one synchronous handler either way, but parking focus on the
 * stable target first, before the very state change that can unmount the button being clicked, is
 * the safer order to keep should a future caller's `onSelectEv` ever do anything synchronous of its
 * own). The name keeps the word "after" because it still answers "what happens after the jump
 * WOULD leave focus stranded", not the literal call order.
 *
 * @param {object} props
 * @param {object} props.model `mapTideFit.stripModel`'s result
 * @param {?object} props.activeRow the window on screen
 * @param {?Function} props.onSelectEv `(row) => void`
 * @param {?Function} props.focusAfterJump called with no arguments right BEFORE `onSelectEv`
 */
export function TideStripFooter({
  model, activeRow = null, onSelectEv = undefined, focusAfterJump = undefined, hasCurve = true,
}) {
  const footer = footerModel({ ...model, hasCurve });
  const nextFit = nextFitCopy(model, activeRow);
  return (
    <div className="wf-tide-strip-footer" data-testid="wf-tide-strip-footer">
      <span>
        {footer.countText != null && <b>{footer.countText}</b>}
        {footer.restText}
      </span>
      {nextFit && nextFit.kind === 'jump' && (
        <button
          type="button"
          className="wf-tide-strip-next"
          data-testid="wf-tide-strip-next"
          onClick={() => {
            // Focus the stable target FIRST — the jump commonly resolves the very fact this
            // button existed for, so it unmounts on the next render, and parking focus before
            // triggering that change is the safer order (adversarial review, accessibility lens;
            // reordered at §3 M3 — see this function's own doc for why).
            focusAfterJump?.();
            onSelectEv?.(nextFit.row);
          }}
        >
          {nextFit.text}
        </button>
      )}
      {nextFit && nextFit.kind === 'beyond' && (
        <span className="wf-tide-strip-beyond" data-testid="wf-tide-strip-beyond">
          {nextFit.text}
        </span>
      )}
      {nextFit && nextFit.kind === 'noStrip' && (
        <span className="wf-tide-strip-beyond" data-testid="wf-tide-strip-nostrip">
          {nextFit.text}
        </span>
      )}
    </div>
  );
}

TideStripFooter.propTypes = {
  model: PropTypes.shape({
    namedCoastal: PropTypes.array,
    dimmed: PropTypes.array,
    matched: PropTypes.array,
    dominantWant: PropTypes.string,
    dominantWantCount: PropTypes.number,
    nextFitRow: PropTypes.oneOfType([PropTypes.object, PropTypes.number]),
    nextFitAny: PropTypes.oneOfType([PropTypes.object, PropTypes.number]),
    fitKnown: PropTypes.bool,
    unserved: PropTypes.bool,
  }).isRequired,
  hasCurve: PropTypes.bool,
  activeRow: PropTypes.object,
  onSelectEv: PropTypes.func,
  focusAfterJump: PropTypes.func,
};

/**
 * The collapsed and open forms are separate bodies, so the toggle button is a DIFFERENT element in each:
 * pressing it remounts it and focus drops to {@code <body>}. The click handler raises this flag; the
 * layout effect on {@code collapsed} then focuses the new toggle and clears it. A collapse that came from
 * elsewhere (the four-day grid's header) never raises it, so focus is not stolen.
 *
 * @returns {Function} the toggle's click handler
 */
function useToggleRefocus(node, collapsed, onToggleCollapse) {
  const refocusToggleRef = useRef(false);
  useLayoutEffect(() => {
    if (!refocusToggleRef.current) return;
    refocusToggleRef.current = false;
    node?.querySelector('[data-testid="wf-tide-strip-toggle"]')?.focus({ preventScroll: true });
  }, [collapsed, node]);
  return () => {
    refocusToggleRef.current = true;
    onToggleCollapse?.();
  };
}

/**
 * Reports the strip's REAL `offsetHeight` up to `onHeightChange`, via the callback-ref +
 * synchronous-measure-then-`ResizeObserver` shape `WindowFirstHeatStrip`'s `--wf-dh-h` uses: open and
 * collapsed are roughly 3× apart (design §2). It used to publish `--tsh` and `wf-tide-strip-on` on the
 * `.wf-map-tab` root for the counts footer's CSS lift; nothing reads either any more (the footer is
 * lifted by `MapView`'s measurement), so neither is written.
 *
 * <p>Reports `null` on unmount OR the moment the strip stops being visible, since a hidden strip
 * (`return null` in the component) unmounts this effect's own node.
 *
 * <p>⚠️ The number (T7 follow-up, Codex P1 on the T7 PR) — `MapCallout`'s own placement band treats this strip as a floor/ceiling bar
 * (`BAND_BAR_SELECTOR`, T7), but that component's `paint()` only ever RUNS on a fixed list of
 * triggers, none of which fired when the strip toggled open ⇄ collapsed. `MapView` is the one
 * place both components already meet, so it is the one place a single state value can retrigger
 * a callout repaint without either `MapTideStrip` or `MapCallout` importing the other. This does
 * NOT hand the number a second job: `MapCallout`'s own `paint()` still re-measures the strip's
 * real rect fresh off the DOM every time it runs, exactly like every other bar — `onHeightChange`
 * exists purely so ITS IDENTITY changing is what makes `paint()` run again in the first place.
 * `null` on cleanup (unmount OR the strip going invisible) for the same reason: a stale height is exactly as wrong as no height at all.
 */
function useStripHeight(node, mapPaneRef, onHeightChange) {
  useEffect(() => {
    const pane = mapPaneRef?.current;
    if (!node || !pane || typeof ResizeObserver === 'undefined') return undefined;
    const write = () => {
      const h = Math.round(node.offsetHeight);
      onHeightChange?.(h);
    };
    write();
    const observer = new ResizeObserver(write);
    observer.observe(node);
    return () => {
      observer.disconnect();
      onHeightChange?.(null);
    };
  }, [node, mapPaneRef, onHeightChange]);
}

/**
 * The upsell is anchored to the teaser row, so the owner is told when that row goes away: the strip
 * stops being visible (a window change, no coast in view) or unmounts (a breakpoint flip). Only the
 * true -> false transition fires, so an upsell opened where the teaser never showed is left alone.
 */
export function useTeaserGone(teaserShown, onTeaserGone) {
  const teaserShownRef = useRef(false);
  const onTeaserGoneRef = useRef(onTeaserGone);
  useEffect(() => { onTeaserGoneRef.current = onTeaserGone; }, [onTeaserGone]);
  useEffect(() => {
    const was = teaserShownRef.current;
    teaserShownRef.current = teaserShown;
    if (was && !teaserShown) onTeaserGoneRef.current?.();
  }, [teaserShown]);
  useEffect(() => () => {
    if (teaserShownRef.current) onTeaserGoneRef.current?.();
  }, []);
}

/**
 * What the strip's root holds: the LITE teaser (tide-pro-gate-plan.md §5.2; `collapsed` has no effect
 * while locked), the collapsed row, or the open header / chart / footer.
 */
function TideStripBody({
  model, tide, activeRow, sunriseTime, sunsetTime, collapsed, locked, onToggle, focusStrip,
  onSelectEv, onOpenUpsell, upsellOpen, upsellId,
}) {
  if (locked) {
    return (
      <LockedTideRow
        tide={tide} onOpenUpsell={onOpenUpsell} upsellOpen={upsellOpen} upsellId={upsellId}
      />
    );
  }
  if (collapsed) return <CollapsedTideRow model={model} tide={tide} onToggle={onToggle} />;
  return (
    <>
      <TideStripHeader tide={tide} onToggleCollapse={onToggle} />
      <TideDayChart tide={tide} sunriseTime={sunriseTime} sunsetTime={sunsetTime} />
      <TideStripFooter
        model={model} activeRow={activeRow} onSelectEv={onSelectEv} focusAfterJump={focusStrip}
        hasCurve={hasTideCurve(tide)}
      />
    </>
  );
}

TideStripBody.propTypes = {
  model: PropTypes.object.isRequired,
  tide: PropTypes.object.isRequired,
  activeRow: PropTypes.object,
  sunriseTime: PropTypes.string,
  sunsetTime: PropTypes.string,
  collapsed: PropTypes.bool.isRequired,
  locked: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  focusStrip: PropTypes.func.isRequired,
  onSelectEv: PropTypes.func,
  onOpenUpsell: PropTypes.func,
  upsellOpen: PropTypes.bool,
  upsellId: PropTypes.string,
};

export default function MapTideStrip(props) {
  const {
    model, tide, activeRow, sunriseTime, sunsetTime, collapsed, onToggleCollapse, onSelectEv,
    mapPaneRef, onHeightChange, locked, onOpenUpsell, upsellOpen, upsellId, onTeaserGone,
  } = resolveStripProps(props);
  const [node, setNode] = useState(null);
  const onToggle = useToggleRefocus(node, collapsed, onToggleCollapse);
  /**
   * Moves focus to the strip's own root after the next-fit jump (adversarial review, accessibility
   * lens) — the strip's own {@code focusAfterJump} target, handed to {@link TideStripFooter}. See
   * that component's own doc for why the target is now a caller-owned callback rather than a fixed
   * behaviour.
   */
  const focusStrip = () => node?.focus();
  useStripHeight(node, mapPaneRef, onHeightChange);
  useTeaserGone(teaserIsShown(locked, model, tide), onTeaserGone);

  if (!stripIsDrawn(model, tide)) return null;

  // The ROOT is kept exactly in every body — the band bar, the footer lift and the obstacle lists all find
  // the strip by `data-testid="wf-tide-strip"`, and `onHeightChange` fires only through `ref={setNode}`.
  return (
    <div
      className="wf-map-tide-strip" ref={setNode} tabIndex={-1}
      role="group" aria-label="Tide" data-testid="wf-tide-strip"
    >
      <TideStripBody
        model={model} tide={tide} activeRow={activeRow} sunriseTime={sunriseTime}
        sunsetTime={sunsetTime} collapsed={collapsed} locked={locked} onToggle={onToggle}
        focusStrip={focusStrip} onSelectEv={onSelectEv} onOpenUpsell={onOpenUpsell}
        upsellOpen={upsellOpen} upsellId={upsellId}
      />
    </div>
  );
}

MapTideStrip.propTypes = {
  model: PropTypes.shape({
    visible: PropTypes.bool,
    representative: PropTypes.string,
    namedCoastal: PropTypes.array,
    dimmed: PropTypes.array,
    matched: PropTypes.array,
    dominantWant: PropTypes.string,
    dominantWantCount: PropTypes.number,
    nextFitRow: PropTypes.oneOfType([PropTypes.object, PropTypes.number]),
    nextFitAny: PropTypes.oneOfType([PropTypes.object, PropTypes.number]),
    fitKnown: PropTypes.bool,
    unserved: PropTypes.bool,
  }),
  tide: PropTypes.object,
  activeRow: PropTypes.object,
  sunriseTime: PropTypes.string,
  sunsetTime: PropTypes.string,
  collapsed: PropTypes.bool,
  onToggleCollapse: PropTypes.func,
  onSelectEv: PropTypes.func,
  mapPaneRef: PropTypes.object,
  onHeightChange: PropTypes.func,
  /** The reader does not have the tide curve (LITE): draw the static Pro teaser instead. */
  locked: PropTypes.bool,
  /** Locked only: the teaser row was pressed; called with the row so focus can return to it. */
  onOpenUpsell: PropTypes.func,
  /** Locked only: whether the upsell popover is open (the row's {@code aria-expanded}). */
  upsellOpen: PropTypes.bool,
  /** Locked only: the popover's element id (the row's {@code aria-controls}). */
  upsellId: PropTypes.string,
  /** Locked only: the teaser stopped being drawn (it hid or unmounted); the upsell anchored to it should close. */
  onTeaserGone: PropTypes.func,
};
