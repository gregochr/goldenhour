import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { foreignModalOverPaneOf } from '../../utils/mapForeignModal.js';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';
import { VERDICT_LABEL, eventWord } from '../../utils/windowFirstCards.js';
import { confidenceTreatment } from '../../utils/confidenceUtils.js';
import { PANEL_STAR_FLOOR } from '../../utils/mapDrilldown.js';
import BestWord from './BestWord.jsx';
import { saysBest, speaksWords } from '../../utils/ratingFace.js';
import { isWorthIt } from '../../utils/tierUtils.js';
import { worthItCount } from '../../utils/verdictWords.js';
import { rampFor } from '../../utils/scoreRamp.js';
import { useTheme } from '../../hooks/useTheme.js';
import { PICK_TEXT } from './WindowControl.jsx';
import VerdictWord from '../shared/VerdictWord.jsx';
import { countWord } from '../../utils/pickGeography.js';
import { verdictScopeSpoken, verdictScopeText } from '../../utils/reachLens.js';
import CloseButton from '../shared/CloseButton.jsx';
import PickMedallion from './PickMedallion.jsx';

/** The EV row this panel is about — `utils/mapEvents.js`'s own shape. */
const ROW_SHAPE = PropTypes.shape({
  past: PropTypes.bool,
  kind: PropTypes.string,
  eventType: PropTypes.string,
  label: PropTypes.string,
  time: PropTypes.string,
  confidence: PropTypes.string,
  pickKind: PropTypes.oneOf(['best', 'also']),
});
/** From `mapVerdict.windowVerdict` — null on a night window or an unrated one. */
const VERDICT_SHAPE = PropTypes.shape({
  tier: PropTypes.string.isRequired,
  scope: PropTypes.shape({ tierMinutes: PropTypes.number }),
});
/** From `mapDrilldown.buildPanelRegionRows`. */
const REGION_SHAPE = PropTypes.shape({
  name: PropTypes.string.isRequired,
  tier: PropTypes.string,
  verdictLabel: PropTypes.string,
  meanRating: PropTypes.number,
  bestRating: PropTypes.number,
  /**
   * The raw minutes behind `driveLabel`. Published rather than internal because it is the row
   * ordering's own second term, and a consumer that re-sorts must read the same number the
   * label was formatted from — but ⚠️ **nothing renders it**: every surface prints `driveLabel`,
   * so a reach figure is formatted in exactly one place. Undeclared here until L7's sweep.
   */
  driveMinutes: PropTypes.number,
  driveLabel: PropTypes.string,
  placeCount: PropTypes.number,
  atFourPlus: PropTypes.number,
  /** Shaped body only (S5a-2): the row's picks facts, from `mapDrilldown.buildPanelRegionRows`. */
  shaped: PropTypes.bool,
  hasPicks: PropTypes.bool,
  outsideCount: PropTypes.number,
});

/** The line under the window's name: its time, its confidence and the pick, when it has them. */
function WindowPanelMeta({ row }) {
  // ⚠️ The app's own three-band label, NOT the spec's "confidence percentage". The only number this
  // app has is `confidenceScalar` — a FILL OPACITY the heat kernel hazes with — so rendering it as
  // "82% confidence" would print a probability nothing computes (map-landing-plan.md §4 #23).
  //
  // ⚠️ **Withheld entirely on a night window**, and the first cut printed it. A night EV row carries
  // `resolveConfidence(null, daysOut(...))` — a horizon-only inference, because no
  // `ConfidenceDeriver` exists for astro or aurora at all — so the panel printed "Medium confidence"
  // directly above its own note saying the event is "scored from darkness, clarity and Kp rather
  // than the solar forecast". This surface is the first anywhere to render an EV row's confidence,
  // so there is no precedent to inherit, and refusing the spec's fake percentage while printing a
  // fake tier one row over would have been the same defect in a quieter font.
  const confidence = row?.kind === 'solar' && row?.confidence ? confidenceTreatment(row.confidence).label : null;
  const pick = row?.pickKind ? PICK_TEXT[row.pickKind] : null;
  return (
    <span className="wf-win-panel-meta" data-testid="wf-win-panel-meta">
      {row?.time}
      {row?.time && confidence ? ' · ' : ''}
      {confidence}
      {pick && (
        <>
          {' · '}
          <PickMedallion kind={row.pickKind} testId="wf-win-panel-pick" />
        </>
      )}
    </span>
  );
}

/** The window's verdict word, with the reach it was judged within when it has one. */
function WindowPanelVerdict({ verdict }) {
  return (
    <span className="wf-win-panel-verdict" data-tier={verdict.tier} data-testid="wf-win-panel-verdict">
      {VERDICT_LABEL[verdict.tier] || VERDICT_LABEL.AWAITING}
      {/* A verdict taken from the drive tier's answer says so (reach-scoped-card-plan R3, D6): printed short,
          spoken long, like the pill's. The rows below are each region as a whole, which the note says. */}
      {verdictScopeText(verdict.scope) && (
        <>
          <span aria-hidden="true" className="wf-win-panel-verdict-scope" data-testid="wf-win-panel-verdict-scope">
            {verdictScopeText(verdict.scope)}
          </span>
          <span className="sr-only">{`, ${verdictScopeSpoken(verdict.scope)}`}</span>
        </>
      )}
    </span>
  );
}

/** The title bar: the window, its time, confidence and pick, the window's verdict, and the close. */
function WindowPanelHead({ row, verdict, onClose }) {
  return (
    <div className="wf-win-panel-head">
      <div className="wf-win-panel-title">
        <b data-testid="wf-win-panel-window">{row?.label ?? ''}</b>
        <WindowPanelMeta row={row} />
      </div>
      {row?.kind === 'solar' && verdict && <WindowPanelVerdict verdict={verdict} />}
      {/* ⚠️ `.wf-win-panel-x` places the ✕ in its own column: this head has three, and grid auto-placement
          would seat it in the MIDDLE, between the title and the verdict word. */}
      <CloseButton
        label={`Close ${row?.label ?? 'this window'}`}
        testId="wf-win-panel-close"
        className="wf-win-panel-x"
        onClick={onClose}
      />
    </div>
  );
}

/** The sentence above the rows, with the lead region's name in bold where the body names one. */
function WindowPanelNote({ note, noteStrong }) {
  return (
    <p className="wf-win-panel-note" data-testid="wf-win-panel-note">
      {noteStrong && note.includes(noteStrong) ? (
        <>
          {note.slice(0, note.indexOf(noteStrong))}
          <b>{noteStrong}</b>
          {note.slice(note.indexOf(noteStrong) + noteStrong.length)}
        </>
      ) : note}
    </p>
  );
}

/**
 * A row's last column: the Pro pill, "not scored", or the best place. Where the window speaks words that place is
 * named only when it says more than the row's own word.
 */
function BestRating({ region, ramp, words }) {
  // An explicit branch (S5a-2, decision 14): a plain Pro pill, a label rather than a door, never "not scored" for a
  // place the reader has no ratings for.
  if (region.shaped && !region.hasPicks) return <span className="wf-lens-pro" data-testid="wf-win-panel-pro">Pro</span>;
  if (region.bestRating == null) return <span className="wf-win-panel-unscored">not scored</span>;
  if (words) {
    return saysBest(region.bestRating, region.verdictLabel)
      ? <BestWord rating={region.bestRating} color={ramp.hex(region.bestRating)} testId="wf-win-panel-swatch" />
      : null;
  }
  return (
    <>
      <i
        aria-hidden="true"
        data-testid="wf-win-panel-swatch"
        className="wf-win-panel-swatch"
        style={{ background: ramp.hex(region.bestRating) }}
      />
      {' '}
      {region.bestRating}
      <span aria-hidden="true">★ best</span>
      <span className="sr-only"> stars, the best here</span>
    </>
  );
}

/** How many of a row's places are good: the count beside its word, or the star count on a past window. */
function RowCount({ region, words }) {
  if (words) {
    return worthItCount(region.atFourPlus, region.placeCount, isWorthIt(region));
  }
  return (
    <>
      {`${region.atFourPlus} of ${region.placeCount} at ${PANEL_STAR_FLOOR}`}
      {/* ⚠️ The glyph is hidden and the word is spoken — this app's standing pattern
          (the retired window popup carried the same
          note): NVDA at its default symbol level does not speak U+2605, so this sentence
          announced as "4 of 9 at 4 plus", with the unit stripped and a dangling plus. */}
      <span aria-hidden="true">★+</span>
      <span className="sr-only"> stars or better</span>
    </>
  );
}

/** One region: its name, how many places are good, its verdict word and its best place. */
function WindowPanelRow({ region, words, ramp, rowRef, onSelectRegion }) {
  // ⚠️ **A real button, and never a `disabled` one** — CLAUDE.md's matrix rule ("a travel
  // day is a div, never a button"). L5 shipped these as DIVS because the level below was
  // unbuilt; L6 built it, `onSelectRegion` is now required, and a review lens caught the
  // ternary that used to choose between them still standing with a dead arm and a comment
  // saying "until then".
  return (
    <button
      type="button"
      ref={rowRef}
      onClick={() => onSelectRegion(region)}
      aria-haspopup="dialog"
      data-testid="wf-win-panel-row"
      data-region={region.name}
      className="wf-win-panel-row"
    >
      <span className="wf-win-panel-name">{region.name}</span>
      {' '}
      <span
        className="wf-win-panel-stat"
        data-testid="wf-win-panel-stat"
        data-outside={region.shaped && !region.hasPicks ? 'true' : undefined}
      >
        {region.shaped && !region.hasPicks ? (
          // Sub-regions S5a-2: a region with none of the reader's places. The words are always
          // "Outside your sub-regions", never "0 of 0" and never a dash.
          <span data-testid="wf-win-panel-outside">
            {`Outside your sub-regions · ${countWord(region.outsideCount, 'place', 'places')}`}
          </span>
        ) : (
          <>
            {/* ⚠️ No reach word. This count is scope-scoped, not reach-gated, and CLAUDE.md's rule
                is that nothing may say "within reach" unless a drive exists to have gated on. The
                drive beside it is the region's own NEAREST measured one, absent where unmeasured
                rather than shown as zero. */}
            {region.driveLabel ? `${region.driveLabel} · ` : ''}
            <RowCount region={region} words={words} />
            {region.shaped && region.outsideCount > 0 && (
              <span data-testid="wf-win-panel-more-outside">{` · ${region.outsideCount} more outside`}</span>
            )}
          </>
        )}
      </span>
      {' '}
      <span
        className="wf-win-panel-word"
        data-tier={region.tier}
        data-testid="wf-win-panel-word"
      >
        {/* ⚠️ **No em-dash arm.** The spec draws one for a night window, and this used to carry
            `?? '—'` for it — dead twice over, as a review lens measured: `buildPanelRegionRows`
            sets `verdictLabel` from `VERDICT_LABEL[tier] || VERDICT_LABEL.AWAITING`, which is
            never nullish, AND a night window yields no rows at all (§4 #27, O-16). It is gone
            for the same reason the sibling `isSolar` branch was — scenery is worse than a gap,
            because it implies a state somebody has thought about.

            ⚠️ **The SHORT form for UNRATED** (unrated-verdict-plan.md U2, review F1): this cell
            is the grid's 62px third track, and "TOO FEW RATED" is ~90px at this word's size, so
            the full word overprinted the region name at 320, 360 and 640–700px. The track is
            the same at every width, so the short form is drawn at every width and the full word
            stays in the row's accessible name (`VerdictWord`, `sr-only`). Keyed on `tier` — the
            same value `verdictLabel` was built from — so the two cannot disagree. */}
        <VerdictWord tier={region.tier} />
      </span>
      {' '}
      <span className="wf-win-panel-best" data-testid="wf-win-panel-best">
        <BestRating region={region} ramp={ramp} words={words} />
      </span>
    </button>
  );
}

/** Why there are no rows. */
function WindowPanelEmpty({ isSolar, scopeIsArea, eventType }) {
  return (
    <p className="wf-win-panel-empty" data-testid="wf-win-panel-empty">
      {/* ⚠️ Three different silences, and they must not share a sentence. A NIGHT window has no
          per-region rollup on the wire at all (O-16) — that is a fact about the payload, not
          about the reader's area. An empty SCOPE is a fact about the scope. Only the third case
          is genuinely "nothing here is answered yet", and even then `scopeIsArea` is false when
          the scope is empty, so the first cut said "no region in the catalogue" about a
          catalogue it had not looked at. */}
      {!isSolar
        ? 'Astro and aurora carry no per-region verdict, so there is nothing to rank here.'
        : `No region in ${scopeIsArea ? 'your area' : 'the map’s current scope'} has a `
          + `${eventWord(eventType)} answer for this window yet.`}
    </p>
  );
}

/**
 * The Map tab's window panel — one window, region by region (map-landing-plan.md §3 L5,
 * `docs/design/map-landing/README.md` §5).
 *
 * <p>The pill says which window and how good it is; this says <em>where</em>. Every region in the
 * reader's scope, ranked on the served mean with its ceiling beside it, because a single 5★ in a
 * flat region is a lucky location rather than a good night.
 *
 * <p><b>Purely presentational.</b> The rows, their order, their counts and the four-way note are
 * all decided by {@code utils/mapDrilldown.js}, which is pure and directly tested.
 *
 * <h2>It is a PANEL, so L3's rule governs it</h2>
 *
 * <p>A press inside the map frame dismisses nothing — {@code useOutsideDismiss} carries that for all
 * of the map's panels so they cannot drift apart. It closes on its own chip, its ✕ or {@code Escape}.
 *
 * <h2>⚠️ Mounted at FRAME level, not inside `.wf-map-chrome-tl`</h2>
 *
 * <p><b>This heading said the opposite, and was true for about an hour.</b> The first cut mounted
 * the panel inside the chrome box on the reasoning that it is a stacking context
 * ({@code position: absolute}, {@code z-index: 1100}), so anything inside composites at 1100 as a
 * unit and the panel would land above the (since removed) 1050 landing card for free. True, and it
 * cost two measured defects: that box is ~36px tall, so the panel's {@code max-height} had no percentage basis and
 * fell back to {@code vh} — the VIEWPORT, taller than the frame by the whole masthead — and rows
 * were clipped by {@code .wf-body--map}'s {@code overflow: hidden} with no scrollbar to reach them;
 * and the bottom chrome (all 1100, later in DOM order) painted over the last rows. L5's own review
 * moved it out to frame level at {@code z-index: 1150}, where {@code 100%} is the frame.
 *
 * <p>⚠️ The note did not follow the move — twice. The obstacle lists in {@code MapLabels}/
 * the retired pins layer carried the same stale claim and were corrected at L6; this heading, which is
 * the original and is marked <em>load-bearing</em>, survived until L7's completeness sweep. It is
 * recorded rather than merely fixed because "the comment did not follow the code" is now this
 * increment's most repeated defect after focus loss.
 */
export default function MapWindowPanel({
  row, verdict, note, noteStrong = null, rows, scopeIsArea = true, onClose, onSelectRegion, focusRegion = null,
}) {
  // The theme's ramp (F4a): a theme change re-renders this and re-colours the swatch.
  const ramp = rampFor(useTheme());
  const words = speaksWords({ eventType: row?.eventType, past: row?.past });
  const rootRef = useRef(null);
  const returnRef = useRef(null);
  useOutsideDismiss({ open: true, rootRef, onDismiss: onClose });

  // ⚠️ **Returning from the level below, focus goes back to the row that opened it.** The region
  // panel replaces this one, so its back arrow destroys itself on the way here and focus would fall
  // to `<body>` — where neither this panel's subtree handler nor `MapView`'s pane-level one is on
  // the dispatch path, leaving `Escape` inert. Returning focus to the invoking control is also the
  // standard behaviour for closing a layer. `focusRegion` is null on a FRESH open, where
  // `WindowControl`'s entry row has already put focus on the pill: this must not steal it, because
  // the reader has not pressed a row yet and the pill is where they came from.
  useEffect(() => {
    // Returning from the level below: the row the reader stepped in from, which is both the correct
    // landing place and inside the pane. On a FRESH open there is no such row, so the panel takes
    // focus itself.
    //
    // ⚠️ **It focuses itself on a fresh open too, and the first cut deliberately did not.** L5 had
    // `WindowControl`'s entry row focus the PILL instead — a fix for the same `<body>` problem, but
    // one that leaves focus OUTSIDE a `role="dialog"` that has just appeared, so a screen reader
    // announces nothing and the press reads as a no-op on the only route into the feature. That is
    // precisely what `MapRegionPanel` diagnoses and fixes one level down; a review lens pointed out
    // that L6 established the rule and did not carry it back up. The pill focus stays where it is:
    // it runs first and is harmless, and it is still the fallback if this panel ever fails to mount.
    (focusRegion ? (returnRef.current ?? rootRef.current) : rootRef.current)?.focus();
  }, [focusRegion]);

  function onKeyDown(e) {
    if (e.key !== 'Escape') return;
    // ⚠️ **STAND DOWN while a dialog from OUTSIDE the map pane is over it**, and do it BEFORE
    // `preventDefault` so the layer above still receives the press. `MapView`'s pane-level handler
    // has carried this rule since L3 and this one did not, which is the whole of
    // `map-landing-plan.md` §4 #37: both handlers run on one press (neither calls
    // `stopPropagation`), so with a dialog over the map the pane's stood down correctly and
    // THIS one operated the panel behind it.
    //
    // ⚠️ It consults the shared predicate in `utils/mapForeignModal.js` — not a local
    // re-derivation. Eight Escape rules on this tab read it, plus the pointer channel in
    // `useOutsideDismiss`; a copy here would be a ninth thing to keep in step, where reading the one
    // predicate is the opposite of that. `foreignModalOverPaneOf` resolves this pane with
    // `closest(MAP_PANE_SELECTOR)` — the same node `MapView`'s own rules pass.
    if (foreignModalOverPaneOf(rootRef.current)) return;
    e.preventDefault();
    onClose();
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={rootRef}
      data-testid="wf-win-panel"
      className="wf-win-panel"
      role="dialog"
      // Focusable programmatically, never a tab stop — the fallback target when the row a reader
      // stepped back from is no longer in the list.
      tabIndex={-1}
      aria-label={`${row?.label ?? 'This window'}, region by region`}
      onKeyDown={onKeyDown}
    >
      <WindowPanelHead row={row} verdict={verdict} onClose={onClose} />

      {/* A shaped reader with no pick in any region on the panel has no note (S5a-2): an empty string draws none. */}
      {note && <WindowPanelNote note={note} noteStrong={noteStrong} />}

      <div className="wf-win-panel-rows">
        {rows.map((region) => (
          <WindowPanelRow
            key={region.name}
            region={region}
            words={words}
            ramp={ramp}
            rowRef={region.name === focusRegion ? returnRef : null}
            onSelectRegion={onSelectRegion}
          />
        ))}
      </div>

      {rows.length === 0 && (
        <WindowPanelEmpty isSolar={row?.kind === 'solar'} scopeIsArea={scopeIsArea} eventType={row?.eventType} />
      )}
    </div>
  );
}

MapWindowPanel.propTypes = {
  row: ROW_SHAPE,
  verdict: VERDICT_SHAPE,
  /** From `mapDrilldown.windowPanelNote`; for a shaped body `shapedWindowPanelNote`, `''` drawing none. */
  note: PropTypes.string.isRequired,
  /** The lead region's bare name, set in bold inside the note (shaped body only). */
  noteStrong: PropTypes.string,
  rows: PropTypes.arrayOf(REGION_SHAPE).isRequired,
  scopeIsArea: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  /** Opens the region panel — required since L6 built it; the rows are its only entry. */
  onSelectRegion: PropTypes.func.isRequired,
  /**
   * The region whose row to return focus to, when this panel is re-entered from that region's own
   * panel. Null on a fresh open, where `WindowControl` has already focused the pill.
   */
  focusRegion: PropTypes.string,
};

WindowPanelMeta.propTypes = { row: ROW_SHAPE };
WindowPanelVerdict.propTypes = { verdict: VERDICT_SHAPE.isRequired };
WindowPanelHead.propTypes = { row: ROW_SHAPE, verdict: VERDICT_SHAPE, onClose: PropTypes.func.isRequired };
BestRating.propTypes = {
  words: PropTypes.bool.isRequired,
  region: REGION_SHAPE.isRequired,
  ramp: PropTypes.shape({ hex: PropTypes.func.isRequired }).isRequired,
};
WindowPanelNote.propTypes = { note: PropTypes.string.isRequired, noteStrong: PropTypes.string };
RowCount.propTypes = { region: REGION_SHAPE.isRequired, words: PropTypes.bool.isRequired };
WindowPanelRow.propTypes = {
  words: PropTypes.bool.isRequired,
  region: REGION_SHAPE.isRequired,
  ramp: PropTypes.shape({ hex: PropTypes.func.isRequired }).isRequired,
  rowRef: PropTypes.shape({ current: PropTypes.any }),
  onSelectRegion: PropTypes.func.isRequired,
};
WindowPanelEmpty.propTypes = {
  isSolar: PropTypes.bool.isRequired,
  scopeIsArea: PropTypes.bool.isRequired,
  eventType: PropTypes.string,
};
