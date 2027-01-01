import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { foreignModalOverPaneOf } from '../../utils/mapForeignModal.js';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';
import { regionStatSegments, PANEL_STAR_FLOOR } from '../../utils/mapDrilldown.js';
import RatingText from './RatingText.jsx';
import VerdictMark, { RuledOutMark } from '../shared/VerdictMark.jsx';
import { RULED_OUT_FACE } from '../../utils/standDown.js';
import { speaksWords } from '../../utils/ratingFace.js';
import { VERDICT_WORDS } from '../../utils/verdictWords.js';
import { glossLead } from '../../utils/regionGloss.js';
import { rampFor } from '../../utils/scoreRamp.js';
import { useTheme } from '../../hooks/useTheme.js';
import { matchState, tideAccessibleClause } from '../../utils/mapTideFit.js';
import { PICK_TEXT } from './WindowControl.jsx';
import TideWave from './TideWave.jsx';
import { countWord } from '../../utils/pickGeography.js';
import CloseButton from '../shared/CloseButton.jsx';
import Chevron from '../shared/Chevron.jsx';
import PickMedallion from './PickMedallion.jsx';

/** A shaped region's outside list collapses only past this many places (sub-regions-plan D11: n > 4). */
export const OUTSIDE_COLLAPSE_OVER = 4;
/** How many outside places stay visible while it is collapsed. */
const OUTSIDE_VISIBLE_WHEN_COLLAPSED = 3;

/** The EV row this panel is about — `utils/mapEvents.js`'s own shape. */
const ROW_SHAPE = PropTypes.shape({
  past: PropTypes.bool,
  eventType: PropTypes.string,
  label: PropTypes.string,
  time: PropTypes.string,
  pickKind: PropTypes.oneOf(['best', 'also']),
  /** The region the pick NAMES — the medallion is withheld unless it is this one. */
  pickRegion: PropTypes.string,
});
/** The window panel's own row for this region — `mapDrilldown.buildPanelRegionRows`. */
const REGION_SHAPE = PropTypes.shape({
  name: PropTypes.string.isRequired,
  tier: PropTypes.string,
  verdictLabel: PropTypes.string,
  meanRating: PropTypes.number,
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
});
/** From `mapDrilldown.buildRegionLocationRows`. */
const SPOT_SHAPE = PropTypes.shape({
  id: PropTypes.any,
  name: PropTypes.string.isRequired,
  /** Null for a place the weather ruled out, which carries {@code ruledOut}. */
  rating: PropTypes.number,
  ruledOut: PropTypes.bool,
  driveLabel: PropTypes.string,
  leaveTime: PropTypes.string,
  leaveDayWord: PropTypes.string,
  /** The served preference-axis tier (tide-window-plan.md §3 T4 item 6) — null for "not a
   * coastal slot with a served tide state", never a drawn claim either way. */
  tideTier: PropTypes.oneOf(['match', 'miss']),
  /** Whether the water is timed to the light; false draws no state letter on a match. */
  tideTimed: PropTypes.bool,
  /** Only meaningful (and only read) alongside `tideTier: 'miss'`. */
  tideShortfall: PropTypes.oneOf(['HIGHER', 'LOWER']),
  /** The served state at the light this window (tide-window-plan.md §4 #21) — read only
   * alongside `tideTier: 'match'`, to letter the glyph with the water it matched. */
  tideState: PropTypes.oneOf(['HIGH', 'MID', 'LOW']),
});
const OUTSIDE_SHAPE = PropTypes.shape({
  id: PropTypes.any, name: PropTypes.string, subRegionId: PropTypes.any, subRegionName: PropTypes.string,
});
/**
 * For a body the server shaped by the reader's picks only (sub-regions S5a-2): this region's facts from
 * `pickGeography.regionPickSummaries`. Null (every Pro, Admin and flag-off reader) draws exactly what the
 * panel always drew.
 */
const PICKS_SHAPE = PropTypes.shape({
  places: PropTypes.number.isRequired,
  allowedPlaces: PropTypes.number.isRequired,
  outsidePlaces: PropTypes.arrayOf(OUTSIDE_SHAPE).isRequired,
  subRegions: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string, name: PropTypes.string, places: PropTypes.number, picked: PropTypes.bool,
  })).isRequired,
  pickedNames: PropTypes.arrayOf(PropTypes.string).isRequired,
});

const GLOSS_SHAPE = PropTypes.shape({ headline: PropTypes.string, detail: PropTypes.string });

/**
 * The words change for a SHAPED body (S5a-2): `picks` carries the region's served facts, and they differ with
 * whether the reader holds a place here. Absent (every Pro, Admin and flag-off reader) both are false.
 */
function shapeOf(picks) {
  return {
    shapedNone: picks != null && picks.allowedPlaces === 0,
    shapedSome: picks != null && picks.allowedPlaces > 0,
  };
}

/** The title bar: back, the region and its window with the pick, the region's verdict, and the close. */
function RegionPanelHead({ row, region, onBack, onClose }) {
  // ⚠️ **Gated on the pick's own REGION, not on its kind alone** — an adversarial review's finding,
  // and the prototype gates it the same way (`map-tab-v4.js`: `x.i===i && x.rid===rid`). §4 #10
  // decided "the kind is all the medallion needs" for the PILL and the window rows, whose subject is
  // the window; this header's subject is a region, so an ungated medallion prints `◎ Best bet`
  // beside a region the forecast did not pick — next to a `Poor` chip, three columns right. That is
  // the same shape as `windowFirstCards`' own warning about "a BEST BET flag for Northumberland on a
  // page framed to the Lakes". A window with no pick, or a pick naming another region, shows none.
  const pick = (row?.pickKind && row?.pickRegion && row.pickRegion === region.name)
    ? PICK_TEXT[row.pickKind] : null;
  return (
    <div className="wf-win-panel-head wf-reg-panel-head">
      <button
        type="button"
        data-testid="wf-reg-panel-back"
        className="wf-reg-back"
        aria-label="Back to every region on this window"
        onClick={onBack}
      >
        &#8592;
      </button>
      <div className="wf-win-panel-title">
        <b data-testid="wf-reg-panel-region">{region.name}</b>
        <span className="wf-win-panel-meta" data-testid="wf-reg-panel-meta">
          {row?.label}
          {row?.time ? ` · ${row.time}` : ''}
          {pick && (
            <>
              {' · '}
              <PickMedallion kind={row.pickKind} testId="wf-reg-panel-pick" />
            </>
          )}
        </span>
      </div>
      {/* The REGION's own verdict, not the window's — the window panel's verdict names its
          strongest region, and a reader who drilled into the third-best one must not be shown that
          region's word over this one's rows. Both come from the same served record through
          `resolveRegionDisplay`, one level apart. */}
      <span className="wf-win-panel-verdict" data-tier={region.tier} data-testid="wf-reg-panel-verdict">
        {/* ⚠️ No `|| AWAITING` fallback, and no `region?.` chain. `buildPanelRegionRows` sets
            `verdictLabel` from `VERDICT_LABEL[tier] || VERDICT_LABEL.AWAITING`, which is never
            nullish, and `region` is a required prop that `onZoomToRegion(region.name)` below would
            throw on anyway. This was the verbatim twin of the arm L6 deleted one file over — a
            completeness sweep found it still standing here. Scenery is worse than a gap: it
            implies a state somebody has thought about. */}
        {region.verdictLabel}
      </span>
      {/* ⚠️ Not "Close this panel", which the level above says: from here the ✕ discards BOTH
          levels, and a reader who has drilled in has no other way to hear that it is not the
          back arrow's sibling. */}
      <CloseButton
        label="Close the drilldown"
        testId="wf-reg-panel-close"
        className="wf-reg-panel-x"
        onClick={onClose}
      />
    </div>
  );
}

/** The stats line: the served segments, or, for a shaped body, what the reader's picks cover. */
function RegionStats({ region, picks, words }) {
  const { shapedNone, shapedSome } = shapeOf(picks);
  const stats = picks == null ? regionStatSegments(region, words) : [];
  return (
    <p className="wf-win-panel-note" data-testid="wf-reg-panel-stats">
      {shapedNone && (
        <span data-testid="wf-reg-panel-stats-none">
          {`${countWord(picks.subRegions.length, 'sub-region', 'sub-regions')} · ${countWord(picks.places, 'place', 'places')} · none picked`}
        </span>
      )}
      {shapedSome && (
        <span data-testid="wf-reg-panel-stats-picked">
          {`${picks.pickedNames.join(', ')} · ${countWord(picks.allowedPlaces, 'place', 'places')} · ${region.atFourPlus} `}
          {words ? VERDICT_WORDS.WORTH_IT.toLowerCase() : (
            <>
              {`at ${PANEL_STAR_FLOOR}`}
              <span aria-hidden="true">★+</span>
              <span className="sr-only"> stars or better</span>
            </>
          )}
        </span>
      )}
      {stats.map((segment, i) => (
        <span key={segment.key}>
          {i > 0 ? ' · ' : ''}
          {segment.text}
          {/* The glyph is hidden and the unit is spoken — this app's standing pattern, because
              NVDA at its default symbol level does not speak U+2605 and the sentence would
              announce as "3 of 9 at 4 plus". */}
          {segment.glyph && <span aria-hidden="true">{segment.glyph}</span>}
          {segment.spoken && <span className="sr-only">{segment.spoken}</span>}
        </span>
      ))}
    </p>
  );
}

/** A region with none of the reader's places: why there are no rows, and the sub-regions it holds. */
function SubRegionIntro({ regionName, picks, outsideSlot }) {
  return (
    <>
      <div className="wf-reg-outside-block" data-testid="wf-reg-panel-outside-block">
        <p className="wf-reg-outside-line">Ratings here are outside your sub-regions.</p>
        {/* The S4 status line and the region's Pro door render here, through `outsideSlot` (S5a-3). */}
        {outsideSlot}
      </div>

      {picks.subRegions.length > 0 && (
        <ul className="wf-reg-subs" data-testid="wf-reg-panel-subs" aria-label={`Sub-regions in ${regionName}`}>
          {picks.subRegions.map((sub) => (
            <li key={sub.key} className="wf-reg-sub" data-testid="wf-reg-panel-sub">
              <span className="wf-reg-sub-name">{sub.name}</span>
              <span className="wf-reg-sub-count">{countWord(sub.places, 'place', 'places')}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A place row's rating: its mark and word, or on a past window its swatch and stars; "Poor" for a ruled-out one. */
function PlaceRating({
  rating, ruledOut, words, ramp,
}) {
  if (ruledOut) {
    return (
      <span className="wf-win-panel-best wf-reg-stars" data-testid="wf-reg-panel-stars">
        <RuledOutMark />
        {' '}
        {RULED_OUT_FACE.word}
      </span>
    );
  }
  const color = ramp.hex(rating);
  return (
    <span className="wf-win-panel-best wf-reg-stars" data-testid="wf-reg-panel-stars">
      {words ? <VerdictMark rating={rating} testId="wf-reg-panel-swatch" /> : (
        <i aria-hidden="true" data-testid="wf-reg-panel-swatch" className="wf-win-panel-swatch" style={{ background: color }} />
      )}
      {' '}
      {words ? <RatingText rating={rating} /> : (
        <>
          {rating}
          <span aria-hidden="true">★</span>
          <span className="sr-only"> stars</span>
        </>
      )}
    </span>
  );
}

/** One place, with its drive, departure, tide and rating. A press selects it on the map. */
function RegionPlaceRow({ spot, words, ramp, onSelectLocation }) {
  return (
    <button
      type="button"
      data-testid="wf-reg-panel-row"
      data-location={spot.name}
      className="wf-win-panel-row wf-reg-row"
      onClick={() => onSelectLocation(spot)}
    >
      <span className="wf-win-panel-name">
        {spot.name}
        {spot.tideTier && (
          <>
            {' '}
            <TideWave
              className="wf-reg-tide"
              testId="wf-reg-panel-tide"
              tier={spot.tideTier}
              shortfall={spot.tideTier === 'miss' ? spot.tideShortfall : null}
              state={matchState(spot.tideTier, spot.tideState, spot.tideTimed)}
            />
            <span className="sr-only">
              {` — ${tideAccessibleClause(spot.tideTier, spot.tideShortfall, spot.tideState, spot.tideTimed)}`}
            </span>
          </>
        )}
      </span>
      {' '}
      <span className="wf-win-panel-stat" data-testid="wf-reg-panel-when">
        {/* ⚠️ Both halves are withheld together and separately, never dashed: an unmeasured
            drive yields no leave-by either (`leaveByParts` returns null the moment a term is
            unknown), and CLAUDE.md's rule is that a figure with nothing behind it is omitted
            rather than rendered as "unknown". */}
        {spot.driveLabel}
        {spot.driveLabel && spot.leaveTime ? ' · ' : ''}
        {spot.leaveTime && `leave ${spot.leaveTime}`}
        {/* The day word only when the departure lands on a different UK day — the same
            midnight-crossing mark the callout's own `Leave by` fact makes, from the one
            function, so a long drive to an early sunrise is marked rather than silently
            wrapped. */}
        {spot.leaveTime && spot.leaveDayWord ? ` (${spot.leaveDayWord})` : ''}
      </span>
      {' '}
      <PlaceRating rating={spot.rating} ruledOut={spot.ruledOut} words={words} ramp={ramp} />
    </button>
  );
}

/** The region's places outside the reader's sub-regions, collapsed past four. The panel keeps the show-all choice. */
function OutsidePlaces({ outside, showAll, onToggle, onSelectLocation }) {
  const outsideSubCount = new Set(outside.filter((p) => p.subRegionName).map((p) => p.subRegionId ?? p.subRegionName)).size;
  const collapsible = outside.length > OUTSIDE_COLLAPSE_OVER;
  const collapsed = collapsible && !showAll;
  const outsideShown = collapsed ? outside.slice(0, OUTSIDE_VISIBLE_WHEN_COLLAPSED) : outside;
  return (
    <>
      <div className="wf-reg-outside-head" data-testid="wf-reg-panel-outside-head">
        <span className="wf-reg-outside-title">Outside your sub-regions</span>
        <span className="wf-reg-outside-count" data-testid="wf-reg-panel-outside-count">
          {outsideSubCount > 0
            ? `${countWord(outside.length, 'place', 'places')} in ${countWord(outsideSubCount, 'sub-region', 'sub-regions')}`
            : countWord(outside.length, 'place', 'places')}
        </span>
      </div>
      <div className="wf-win-panel-rows" data-testid="wf-reg-panel-outside-rows">
        {outsideShown.map((place) => (
          <button
            type="button"
            key={place.id ?? place.name}
            data-testid="wf-reg-panel-outside-row"
            data-location={place.name}
            className="wf-win-panel-row wf-reg-row wf-reg-outside-row"
            onClick={() => onSelectLocation(place)}
          >
            <span className="wf-win-panel-name">{place.name}</span>
            {place.subRegionName && (
              <>
                {' '}
                <span className="wf-win-panel-stat">{place.subRegionName}</span>
              </>
            )}
          </button>
        ))}
        {collapsible && (
          // A real toggle that stays mounted, so focus stays on it and Escape keeps working.
          <button
            type="button"
            data-testid="wf-reg-panel-show-all"
            className="wf-reg-show-all"
            aria-expanded={showAll}
            onClick={onToggle}
          >
            {`All ${outside.length} outside places`}
            <Chevron open={showAll} />
          </button>
        )}
      </div>
    </>
  );
}

/** The served narrative for this region and window. */
function RegionGloss({ gloss }) {
  return (
    <p className="wf-reg-gloss" data-testid="wf-reg-panel-gloss">
      {gloss.headline && (
        <b>{gloss.detail ? glossLead(gloss.headline) : gloss.headline}</b>
      )}
      {gloss.headline && gloss.detail ? ' ' : ''}
      {gloss.detail}
    </p>
  );
}

/** Why a region with places the reader may see has no rows. */
function RegionEmpty({ regionName, shapedSome }) {
  return (
    <p className="wf-win-panel-empty" data-testid="wf-reg-panel-empty">
      {/* ⚠️ **"this window", not the event word.** `windowFirstCards.eventWord` has no night
          arm — anything that is not SUNRISE is "sunset" — so the moment O-16 serves a night
          rollup and the window panel gains night rows, drilling into an ASTRO window would
          print "rated for this sunset yet". Nothing here needs to name the event side: the
          header two inches up already says which window this is. */}
      {shapedSome
        ? `Nothing in your sub-regions in ${regionName} is rated for this window yet.`
        : `Nothing in ${regionName} is rated for this window yet.`}
    </p>
  );
}

/**
 * The Map tab's region panel — one region, on one window (map-landing-plan.md §3 L6,
 * `docs/design/map-landing/README.md` §5).
 *
 * <p>The drilldown's second and last level. The pill says which window; the window panel says which
 * region; this says which PLACE, and a press selects it on the map (its card is the place view).
 *
 * <p><b>Purely presentational.</b> The stats segments, the location rows and their order all come
 * from {@code utils/mapDrilldown.js}, which is pure and directly tested. The header's own figures
 * are the window panel row the reader pressed, carried through rather than recomputed.
 *
 * <h2>⚠️ It REPLACES the window panel rather than stacking on it</h2>
 *
 * <p>The design gives it a back arrow, not a second frame — so there is one panel on screen at any
 * moment, one z-index and one {@code useOutsideDismiss} root. That is also what keeps the shell's
 * two-deep dialog rule intact when the sheet opens over the map ({@code map-tab-v2-plan.md} O-20):
 * these panels are not {@code Modal}s and must not become them, and a stack of two would be the
 * first thing to make somebody reach for one.
 *
 * <h2>⚠️ Escape goes BACK, not away, and the pane agrees</h2>
 *
 * <p>This handler calls {@code onBack}, and {@code MapView}'s pane-level handler tests the region
 * level before the panel level for the same reason — the panel's own {@code onKeyDown} does not
 * {@code stopPropagation}, so both run on one press and both must reach the same conclusion
 * (map-landing-plan.md §4 #28). They are idempotent together: both read the pre-update render's
 * region and both clear it.
 *
 * <h2>A night window cannot reach this panel</h2>
 *
 * <p>{@code buildPanelRegionRows} returns no rows at all for an astro or aurora window — nothing
 * serves a per-region night rollup (map-tab-v2-plan.md <b>O-16</b>) — and the only way in is
 * pressing one of those rows. So there is no night branch here, and adding one would be the dead
 * {@code isSolar} arm §4 #27 already records having built and deleted once.
 */
export default function MapRegionPanel({
  row, region, locations, gloss, onBack, onClose,
  onZoomToRegion, onSelectLocation, picks, outsideSlot, actionsSlot, footerSlot,
}) {
  // The theme's ramp (F4a): a theme change re-renders this and re-colours the swatch.
  const ramp = rampFor(useTheme());
  const words = speaksWords({ eventType: row?.eventType, past: row?.past });
  const rootRef = useRef(null);
  const [showAllOutside, setShowAllOutside] = useState(false);
  useOutsideDismiss({ open: true, rootRef, onDismiss: onClose });

  // ⚠️ **Focus the panel itself on mount, and this is the THIRD time this plan has paid for not
  // doing it.** The control that opens this panel is a row INSIDE the window panel, which this
  // panel replaces — so the press destroys its own button and focus falls to `<body>`. From there
  // neither this component's subtree `onKeyDown` nor `MapView`'s pane-level one is on the dispatch
  // path, so `Escape` is inert on the only route in: measured in Chromium, WebKit and Firefox, and
  // universal for a keyboard reader, who must focus the row to press it.
  // `WindowControl.jsx`'s drilldown entry carries the same fix with the same reasoning, added one
  // phase ago; `MapCallout` carries a third. It focuses the ROOT rather than the back arrow because
  // this is a `role="dialog"` — moving focus into it is also what makes a screen reader announce
  // the panel at all, where before the press read as a no-op.
  useEffect(() => { rootRef.current?.focus(); }, []);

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
    onBack();
  }

  const { shapedNone, shapedSome } = shapeOf(picks);
  const outside = picks?.outsidePlaces ?? [];
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={rootRef}
      data-testid="wf-reg-panel"
      data-map-obstacle="box"
      className="wf-win-panel wf-reg-panel"
      role="dialog"
      // Programmatically focusable, not a tab stop — `RegionsJump`'s dialog does the same.
      tabIndex={-1}
      aria-label={`${region.name}, ${row?.label ?? 'this window'}`}
      onKeyDown={onKeyDown}
    >
      <RegionPanelHead row={row} region={region} onBack={onBack} onClose={onClose} />

      <RegionStats region={region} picks={picks} words={words} />

      {shapedNone && <SubRegionIntro regionName={region.name} picks={picks} outsideSlot={outsideSlot} />}

      <div className="wf-win-panel-rows">
        {locations.map((spot) => (
          <RegionPlaceRow key={spot.id ?? spot.name} spot={spot} words={words} ramp={ramp} onSelectLocation={onSelectLocation} />
        ))}
      </div>

      {locations.length === 0 && !shapedNone && <RegionEmpty regionName={region.name} shapedSome={shapedSome} />}

      {shapedSome && outside.length > 0 && (
        <OutsidePlaces
          outside={outside}
          showAll={showAllOutside}
          onToggle={() => setShowAllOutside((v) => !v)}
          onSelectLocation={onSelectLocation}
        />
      )}

      {gloss && <RegionGloss gloss={gloss} />}

      <div className="wf-reg-actions">
        <button
          type="button"
          data-testid="wf-reg-panel-zoom"
          className="wf-btn wf-btn--secondary wf-reg-action-primary"
          onClick={() => onZoomToRegion(region.name)}
        >
          <span aria-hidden="true">◍</span>
          {' Zoom to region'}
        </button>
        {/* The S4 change button renders here, through `actionsSlot` (S5a-3). */}
        {actionsSlot}
      </div>

      {/* Under the actions, through `footerSlot` (S5a-3): the "Every sub-region" door for a region with picks. */}
      {footerSlot && (
        <div className="wf-reg-foot" data-testid="wf-reg-panel-foot">{footerSlot}</div>
      )}
    </div>
  );
}

MapRegionPanel.propTypes = {
  row: ROW_SHAPE,
  region: REGION_SHAPE.isRequired,
  locations: PropTypes.arrayOf(SPOT_SHAPE).isRequired,
  /** This region's served narrative for this window — `regionGloss.buildRegionGlossIndex`. */
  gloss: GLOSS_SHAPE,
  onBack: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onZoomToRegion: PropTypes.func.isRequired,
  onSelectLocation: PropTypes.func.isRequired,
  picks: PICKS_SHAPE,
  /** Inside the no-picks block: the S4 status line and the region door (S5a-3). */
  outsideSlot: PropTypes.node,
  /** In the actions row: the S4 change button (S5a-3). */
  actionsSlot: PropTypes.node,
  /** Under the actions row: the "Every sub-region" door, for a region where the reader holds a pick (S5a-3). */
  footerSlot: PropTypes.node,
};

RegionPanelHead.propTypes = {
  row: ROW_SHAPE,
  region: REGION_SHAPE.isRequired,
  onBack: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
RegionStats.propTypes = { region: REGION_SHAPE.isRequired, picks: PICKS_SHAPE, words: PropTypes.bool.isRequired };
PlaceRating.propTypes = {
  rating: PropTypes.number,
  ruledOut: PropTypes.bool,
  words: PropTypes.bool.isRequired,
  ramp: PropTypes.shape({ hex: PropTypes.func.isRequired }).isRequired,
};
SubRegionIntro.propTypes = {
  regionName: PropTypes.string.isRequired,
  picks: PICKS_SHAPE.isRequired,
  outsideSlot: PropTypes.node,
};
RegionPlaceRow.propTypes = {
  words: PropTypes.bool.isRequired,
  spot: SPOT_SHAPE.isRequired,
  ramp: PropTypes.shape({ hex: PropTypes.func.isRequired }).isRequired,
  onSelectLocation: PropTypes.func.isRequired,
};
OutsidePlaces.propTypes = {
  outside: PropTypes.arrayOf(OUTSIDE_SHAPE).isRequired,
  showAll: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  onSelectLocation: PropTypes.func.isRequired,
};
RegionGloss.propTypes = { gloss: GLOSS_SHAPE.isRequired };
RegionEmpty.propTypes = { regionName: PropTypes.string.isRequired, shapedSome: PropTypes.bool.isRequired };
