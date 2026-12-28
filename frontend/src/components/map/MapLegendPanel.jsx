import { useRef } from 'react';
import PropTypes from 'prop-types';
import { foreignModalOverPaneOf } from '../../utils/mapForeignModal.js';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';
import { useFitToFrame } from '../../hooks/useFitToFrame.js';
import { rampFor } from '../../utils/scoreRamp.js';
import { useTheme } from '../../hooks/useTheme.js';
import { AURORA_RAMP } from '../../utils/auroraRamp.js';
import { RING_TIERS } from '../../utils/reachRings.js';
import { formatDriveDuration } from '../../utils/briefingDisplay.js';
import TopicIcon from './TopicIcon.jsx';
import GuideLink, { GuideWhy } from '../guide/GuideLink.jsx';
import { picksNoteText } from '../../utils/pickGeography.js';
import { SubRegionActionButton } from '../subregions/SubRegionActions.jsx';
import Caret from '../shared/Caret.jsx';
import MapLegendCounts from './MapLegendCounts.jsx';
import MarkKey from './MarkKey.jsx';
import { VERDICT_WORDS } from '../../utils/verdictWords.js';

/** Below this handover fraction the field is still whole — README §8's first zoom state. */
const HANDOVER_FIELD_MAX = 0.05;
/** Above this fraction the field has settled to its floor wash — README §8: "Locations". */
const HANDOVER_LOCATIONS_MIN = 0.92;

/**
 * The Legend panel's three-state handover copy, from the same `t` `MapHeatLayer.fadeAt(zoom).markers`
 * computes — one number, one place it is turned into words.
 *
 * <p>⚠️ It used to add "so the indicator can never disagree with what is actually painting", and
 * that safety property is gone: `markers` was the old location-marker opacity, and nothing paints at it now
 * (the markers are gone). The indicator is still HONEST — `fadeAt`'s
 * other half, `heat`, ramps the field 1 → 0.35 across the identical band, so `Field` / `Handing
 * over` / `Locations` does track a real, visible change, and what it hands over TO is `MapLabels`'
 * chips, exactly as the bundle intends. But the two halves are now separate numbers from one
 * function rather than one number with two consumers: a future change to the field's own ramp can
 * move the picture without moving this text.
 *
 * <p>Exported (pure, no DOM) so the three bands can be pinned directly on the number rather than by
 * reverse-engineering a zoom that happens to land in each one.
 *
 * @param {number} t 0–1, `fadeAt(zoom).markers`
 * @returns {{label: string, detail: string}}
 */
export function handoverPhase(t) {
  if (t < HANDOVER_FIELD_MAX) return { label: 'Regions', detail: 'the broad picture' };
  if (t > HANDOVER_LOCATIONS_MIN) {
    return { label: 'Places', detail: 'individual spots, region colour behind' };
  }
  return { label: 'Zooming in', detail: 'regions giving way to places' };
}

/** The bar's colour key: the low word, the ramp, the high word. */
function LegendBarRamp({ colourKey }) {
  return (
    <span data-testid="wf-map-heat-legend" className="wf-legend-bar-key">
      <span>{colourKey.low}</span>
      {' '}
      <span
        aria-hidden="true"
        data-testid="wf-map-heat-legend-ramp"
        className={colourKey.aurora ? 'wf-map-key-ramp wf-map-key-ramp-aurora' : 'wf-map-key-ramp'}
        style={{ background: colourKey.gradient }}
      />
      {' '}
      <span>{colourKey.high}</span>
      {/* After the visible words, so the accessible name still starts with them (WCAG 2.5.3). */}
      <span className="sr-only">, map legend: {colourKey.label}</span>
    </span>
  );
}

/** What the bar says: the unscored line while the window has no scores, else the colour key, else "Legend". */
function LegendBarContent({
  windowUnscored, unscoredLineShown, unscoredLineText, colourKey,
}) {
  if (windowUnscored) {
    return (
      <span className="wf-legend-bar-line">
        {unscoredLineShown ? (
          <>
            <span className="sr-only">Legend: </span>
            <span data-testid="wf-map-heat-unscored">{unscoredLineText}</span>
          </>
        ) : 'Legend'}
      </span>
    );
  }
  if (!colourKey) return 'Legend';
  return <LegendBarRamp colourKey={colourKey} />;
}

/** The words under the popover's ramp bar, or on a past window the whole-star labels. */
function LegendRampLabels({ aurora, words }) {
  if (aurora) {
    return (
      <>
        <span>{`${VERDICT_WORDS.STAND_DOWN}: dark sky, no show`}</span>
        <span>{VERDICT_WORDS.MAYBE}</span>
        <span>{`${VERDICT_WORDS.WORTH_IT}: bright aurora`}</span>
      </>
    );
  }
  if (words) {
    return (
      <>
        <span>{VERDICT_WORDS.STAND_DOWN}</span>
        <span>{VERDICT_WORDS.MAYBE}</span>
        <span>{VERDICT_WORDS.WORTH_IT}</span>
      </>
    );
  }
  return (
    <>
      <span>1&#9733; {VERDICT_WORDS.STAND_DOWN.toLowerCase()}</span>
      <span>3&#9733;</span>
      <span>5&#9733; {VERDICT_WORDS.WORTH_IT.toLowerCase()}</span>
    </>
  );
}

/**
 * The popover's colour key: the "not scored yet" row, the ramp bar, its labels and, on a window that speaks words,
 * what the four marks mean.
 */
function LegendRampKey({
  aurora, words, eventType, unscored, unscoredText, ramp,
}) {
  return (
    <>
      {/* "Not scored yet" (Fell F5f, from the old toolbar cluster): a key row, while the window is unscored. */}
      {unscored && (
        <div data-testid="wf-legend-unscored" className="wf-legend-ground">
          <span className="wf-legend-ground-item">
            <i aria-hidden="true" className="wf-legend-swatch" />
            {unscoredText}
          </span>
        </div>
      )}
      {aurora && <div className="wf-legend-ramp-label">Colour = aurora rating</div>}
      <div
        data-testid="wf-legend-ramp"
        className={aurora ? 'wf-legend-ramp wf-legend-ramp-aurora' : 'wf-legend-ramp'}
        style={{ background: aurora ? AURORA_RAMP.gradientCss() : ramp.gradientCss }}
      />
      <div className="wf-legend-ramp-row">
        <LegendRampLabels aurora={aurora} words={words} />
      </div>
      {words && <MarkKey eventType={eventType} />}
    </>
  );
}

/** The ground states beside the ramp's "rated": thin sample, sub-region picks, stand-downs and big seas. */
function LegendGroundKeys({
  aurora, groundKey, picks, stoodKey, seasKey,
}) {
  return (
    <>
      {/* thin-sample plan F4: the two ground states beside the ramp's "rated" — the hatch is drawn
          around places nobody has rated for this window, plain ground where there are no places.
          Solar windows only; an aurora night draws no hatch, so its key has none. */}
      {!aurora && groundKey && (
        <div data-testid="wf-legend-ground" className="wf-legend-ground">
          <span className="wf-legend-ground-item">
            <i aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-hatch" />
            <i aria-hidden="true" className="wf-legend-ring" data-testid="wf-legend-unrated-ring" />
            not rated yet
          </span>
          <span className="wf-legend-ground-item">
            <i aria-hidden="true" className="wf-legend-swatch" />
            no places
          </span>
        </div>
      )}

      {/* Sub-regions S5a: the two ground states of a body shaped by the reader's picks, after "not rated
          yet / no places". "Outside your sub-regions" carries a plain Pro pill - a label, not a door. The
          dashed row names the outline, which is not drawn for a reader with no picks. */}
      {!aurora && picks && (
        <div data-testid="wf-legend-picks" className="wf-legend-ground">
          <span className="wf-legend-ground-item" data-testid="wf-legend-outside">
            <i aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-outside" />
            outside your sub-regions
            <span className="wf-lens-pro">Pro</span>
            <GuideWhy section="subRegions" testId="guide-why-outside" />
          </span>
          {picks.allowed > 0 && (
            <span className="wf-legend-ground-item" data-testid="wf-legend-yours">
              <i aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-picks" />
              your sub-regions
            </span>
          )}
        </div>
      )}

      {/* Big-seas plan F3: the stand-down hatch's key, while the hatch is drawn (solar, with a
          weather stand-down in the window), beside the ground key. */}
      {stoodKey && !aurora && (
        <div data-testid="wf-legend-standdown">
          <div className="wf-legend-ramp-label">Stood down</div>
          <div className="wf-legend-ground">
            <span className="wf-legend-ground-item">
              <i aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-standdown" />
              ruled out by the weather, cause named on the ground
            </span>
          </div>
          <div data-testid="wf-legend-standdown-note" className="wf-legend-note">
            Hatched: a region stood down for this window. Not a weather warning.
          </div>
        </div>
      )}

      {/* Big-seas plan F2: the chip's key, while chips are drawn (one condition with the chip mount,
          the `viewlineShown` pattern). The swatch is the chip's own plate and bolt, so the key
          reads as the thing it names; "ringed" is the aligned chip's second ring. */}
      {seasKey && !aurora && (
        <div data-testid="wf-legend-bigseas">
          <div className="wf-legend-ramp-label">Big seas</div>
          <div className="wf-legend-ground">
            <span className="wf-legend-ground-item">
              <i aria-hidden="true" className="wf-legend-swatch-seas">
                <TopicIcon type="BIG_SEAS" className="wf-topic-ico-inline" />
              </i>
              waves onto a pier or lighthouse at high water &middot; ringed when high water is on the light
            </span>
          </div>
        </div>
      )}
    </>
  );
}

/** The Field → Handing over → Places indicator. */
function LegendHandover({ fraction }) {
  const phase = handoverPhase(fraction);
  const barWidthPct = Math.round(100 - fraction * 80);
  return (
    <div data-testid="wf-legend-hand" className="wf-legend-hand">
      <span className="wf-legend-hand-bar">
        <i style={{ width: `${barWidthPct}%` }} />
      </span>
      <span className="wf-legend-hand-txt">
        <b>{phase.label}</b>
        {phase.detail}
      </span>
    </div>
  );
}

/** The reach-rings toggle: ring tiers worded as distances, or as durations once a drive is measured. */
function RingsToggle({ enabled, onToggle, reachMeasured }) {
  const ringTierText = reachMeasured
    ? RING_TIERS.map((tier) => formatDriveDuration(tier.minutes)).join(', ')
    : RING_TIERS.map((tier) => `${tier.mi} mi`).join(', ');
  return (
    <button
      type="button"
      data-testid="wf-legend-rings-toggle"
      aria-pressed={enabled}
      className={`wf-legend-ring-toggle${enabled ? ' on' : ''}`}
      onClick={onToggle}
    >
      <span aria-hidden="true" className="wf-legend-ring-box" />
      Reach rings &middot; {ringTierText}
    </button>
  );
}

/** The notes under the toggle: the picks sentence, the way in, then the ground or viewline note. */
function LegendNotes({ aurora, picks, viewlineShown }) {
  return (
    <>
      {!aurora && picks && (
        <div data-testid="wf-legend-picks-note" className="wf-legend-note">
          {picksNoteText(picks)}
        </div>
      )}
      {/* A reader with no pick yet gets the way in, under the sentence that asks for it (S5a-3). */}
      {!aurora && picks && picks.allowed === 0 && (
        <SubRegionActionButton className="wf-btn wf-btn--secondary" testId="wf-legend-picks-action" />
      )}

      {aurora ? (
        viewlineShown && (
          <div data-testid="wf-legend-note" className="wf-legend-note">
            The line is where the aurora clears the northern horizon on camera; a dashed line is
            the forecast, a solid one is live.
          </div>
        )
      ) : (
        <div data-testid="wf-legend-note" className="wf-legend-note">
          Colour appears only near rated locations, and only over land. Later days look
          hazier &mdash; lower confidence.
        </div>
      )}
    </>
  );
}

/** Everything in the popover above the guide link; the shell keeps the popover's own node. */
function LegendPanelBody({
  variant = 'solar', ramp, windowUnscored, unscoredLineShown, unscoredLineText, handoverFraction, ringsEnabled,
  onToggleRings, hasHome = false, reachMeasured = false, viewlineShown = false, groundKey = true, stoodKey = false,
  seasKey = false, picks = null, words = false, eventType,
}) {
  const aurora = variant === 'aurora';
  return (
    <>
      <LegendRampKey
        aurora={aurora}
        words={words}
        eventType={eventType}
        unscored={windowUnscored && unscoredLineShown}
        unscoredText={unscoredLineText}
        ramp={ramp}
      />
      <LegendGroundKeys aurora={aurora} groundKey={groundKey} picks={picks} stoodKey={stoodKey} seasKey={seasKey} />
      <LegendHandover fraction={handoverFraction} />
      {hasHome && <RingsToggle enabled={ringsEnabled} onToggle={onToggleRings} reachMeasured={reachMeasured} />}
      <LegendNotes aurora={aurora} picks={picks} viewlineShown={viewlineShown} />
    </>
  );
}

/**
 * The Map tab's legend (map-tab-v2-plan.md §3 P10, `docs/design/map-tab-v2/README.md` §8; Fell F5f, design D7) —
 * the LEGEND BAR (desktop and tablet, bottom-left: the colour ramp from its low word to its high word, and a ⌃) opening
 * ONE popover above it: the ramp bar, whole-star labels, the "not scored yet" key row, the Field → Handing over →
 * Locations indicator, the reach-rings toggle, the confidence note and, as its footer, the counts ("N of M shown",
 * which used to float at the map's bottom-centre). The bar carries the "not scored yet" line in place of the ramp
 * while the window is unscored.
 *
 * <p>⚠️ <b>The ramp bar paints from `ramp.gradientCss`, never the design bundle's own HTML.</b>
 * The bundle's `.legbar` gradient is the STALE red-amber-green ramp from before the temperature
 * scale shipped — copying it would invert what the field's own colours mean, exactly the trap
 * map-tab-v2-plan.md §4.5 records: "the legend paints from `rampFor(theme).gradientCss`", not a second,
 * hand-authored gradient that can drift from the kernel's own stops.
 *
 * <p>Purely presentational and fully controlled, like `FiltersPopover`/`WindowControl`: every value
 * and setter is a prop, and this component owns only its own open/close plumbing (click-outside,
 * `Escape`) plus the row markup.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {Function} props.onOpenChange
 * @param {?{label: string, aurora: boolean, low: string, high: string, gradient: string}} [props.colourKey] the bar's
 *   ramp words and gradient (MapView's one source, the phone Layers legend reads the same); absent, the bar says "Legend"
 * @param {boolean} [props.windowUnscored] the window on screen is not scored: the bar says so in place of the ramp
 * @param {boolean} [props.unscoredLineShown] whether the "not scored yet" line has words to show
 * @param {*} [props.unscoredLineText] the line's words
 * @param {object} [props.countsProps] {@link MapLegendCounts}'s props (without `srOnly`); absent, no counts
 * @param {number} props.handoverFraction `MapHeatLayer.fadeAt(zoom).markers` — 0 when the field is
 *   not offered at all (the panel is not mounted in that case, but the prop stays required so a
 *   caller cannot forget to thread the live zoom through)
 * @param {boolean} props.ringsEnabled the shared `MapView` state `MapHeatLayer`'s canvas rings and
 *   `MapLabels`' ring labels already read — this toggle is P10's first WRITER of it
 * @param {Function} props.onToggleRings
 * @param {boolean} [props.hasHome] whether a real home COORDINATE exists — absent, the toggle is
 *   withheld entirely (the app's own "a control whose every press does nothing is banned outright"
 *   rule, `FiltersPopover`'s identical scope-row gate): with no home there is nothing for a ring to
 *   be drawn around, on any surface. ⚠️ The caller MUST derive this the same way `MapHeatLayer`'s
 *   ring paint and `MapLabels`' ring-label candidates do — `homeCoords?.lat != null &&
 *   homeCoords?.lon != null` — never from `heat.hasHome`, a different roster-level signal that can
 *   be true while `homeCoords` itself has not resolved (adversarial review C4: MapView's first cut
 *   passed `heat.hasHome` here and could show a toggle with nothing for either sibling to draw).
 * @param {'solar'|'aurora'} [props.variant] which ramp the panel describes (aurora-heat-plan.md §3
 *   A3). `'aurora'` paints the bar from {@link AURORA_RAMP}`.gradientCss()` — never
 *   `ramp.gradientCss`, for the reason above — and words the labels and note for an aurora
 *   night; the handover indicator and the reach-rings toggle are the same in both.
 * @param {?{allowed: number, total: number}} [props.picks] present ONLY for a body the server shaped by
 *   the reader's sub-regions (S5a): {@code allowed} the places the picks cover (the served
 *   {@code allowedLocationIds} count), {@code total} the roster. Adds the two ground rows and the note.
 *   Null (every Pro, Admin and flag-off reader) renders exactly what it did.
 * @param {boolean} [props.viewlineShown] whether the viewline overlay is actually mounted; the
 *   aurora note exists only when it is (the note names the line; with no line there is no note)
 * @param {boolean} [props.reachMeasured] whether a real drive time gates this reader's reach lens
 *   (§5.2's honesty rule) — the toggle states the ring tiers as a DISTANCE by default and only
 *   upgrades to durations once a measured drive exists, the same rule `MapLabels`' own ring labels
 *   and the since-deleted `WindowRowFieldMap`'s ring labels already apply.
 */
export default function MapLegendPanel({
  open, onOpenChange, colourKey = null, windowUnscored = false, unscoredLineShown = false, unscoredLineText = null,
  countsProps = null, ...body
}) {
  // The theme's ramp (F4a): a theme change re-renders this and re-paints the bar.
  const ramp = rampFor(useTheme());
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const chipRef = useRef(null);

  // Opens UP from the bottom-left chip, so it is the frame's TOP edge it can run past: the room stops under
  // the top-left chrome group (window pill, big-seas line, topic chips), not at the frame's top.
  useFitToFrame(panelRef, rootRef, { direction: 'up', open, clearTopChrome: true });


  // A press on the MAP dismisses nothing — `useOutsideDismiss` carries that rule for all four map
  // panels so they cannot drift apart.
  //
  // ⚠️ **No `enabled` gate, and the reason is a mount condition rather than this component.** Its
  // two siblings pass `!isMobile` because they become a portalled `BottomSheet` on a phone; this
  // panel is simply not mounted there (`MapView` gates it on `!isMobile`). ⚠️ If it ever grows a
  // phone surface — `map-tab-v2-plan.md` **O-15** option (b) proposes exactly a `BottomSheet`
  // variant — this call needs the gate, or the first tap inside the sheet will close it.
  useOutsideDismiss({
    open, rootRef, onDismiss: () => onOpenChange(false),
  });

  function onKeyDown(e) {
    // ⚠️ Stand down entirely while a dialog from OUTSIDE the map pane is over it — the same
    // predicate `MapView`'s pane handler and the drilldown's two panels read. Without it this
    // operates the map BEHIND an open sheet: `map-landing-plan.md`
    // §4 #37 recorded that for the two panels, and an accessibility lens then found this control
    // is on the very route that reaches them — a keyboard reader gets here by Tabbing out of the
    // non-trapping sheet onto the pill, so the drilldown cannot be opened behind a sheet without
    // opening THIS first.
    if (foreignModalOverPaneOf(rootRef.current)) return;
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      // The panel unmounts with whatever held focus inside it: hand that to the chip that opened it.
      if (panelRef.current?.contains(document.activeElement)) {
        chipRef.current?.focus({ preventScroll: true });
      }
      onOpenChange(false);
    }
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={rootRef} data-testid="wf-legend" className="wf-legend" onKeyDown={onKeyDown}>
      <button
        ref={chipRef}
        type="button"
        data-testid="wf-legend-chip"
        className="wf-legend-bar"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="wf-legend-panel"
        onClick={() => onOpenChange(!open)}
      >
        <LegendBarContent
          windowUnscored={windowUnscored}
          unscoredLineShown={unscoredLineShown}
          unscoredLineText={unscoredLineText}
          colourKey={colourKey}
        />
        <Caret className="wf-caret--up" />
      </button>

      {open && (
        <div ref={panelRef} id="wf-legend-panel" data-testid="wf-legend-panel" className="wf-legend-panel" role="dialog" aria-label="Map legend">
          <LegendPanelBody
            {...body}
            ramp={ramp}
            windowUnscored={windowUnscored}
            unscoredLineShown={unscoredLineShown}
            unscoredLineText={unscoredLineText}
          />
          <div className="wf-legend-guide">
            <GuideLink section="colour" label="What the map colours mean" />
          </div>
          {countsProps && <MapLegendCounts {...countsProps} />}
        </div>
      )}
      {/* The same counts while the popover is closed: always in the accessibility tree, never visible. */}
      {!open && countsProps && <MapLegendCounts srOnly {...countsProps} />}
    </div>
  );
}

const COLOUR_KEY_SHAPE = PropTypes.shape({
  label: PropTypes.string.isRequired,
  aurora: PropTypes.bool,
  low: PropTypes.string.isRequired,
  high: PropTypes.string.isRequired,
  gradient: PropTypes.string.isRequired,
});

LegendBarRamp.propTypes = { colourKey: COLOUR_KEY_SHAPE.isRequired };

const PICKS_SHAPE = PropTypes.shape({ allowed: PropTypes.number.isRequired, total: PropTypes.number.isRequired });

/** The theme's ramp, read only where a solar key is drawn. */
const RAMP_SHAPE = PropTypes.shape({ gradientCss: PropTypes.string.isRequired });

/** The popover's own props: the panel takes them and hands them on to {@link LegendPanelBody}. */
const BODY_PROP_TYPES = {
  handoverFraction: PropTypes.number.isRequired,
  ringsEnabled: PropTypes.bool.isRequired,
  onToggleRings: PropTypes.func.isRequired,
  hasHome: PropTypes.bool,
  reachMeasured: PropTypes.bool,
  variant: PropTypes.oneOf(['solar', 'aurora']),
  words: PropTypes.bool,
  eventType: PropTypes.string,
  viewlineShown: PropTypes.bool,
  /** Whether the hatch is drawn for this window (solar, and rated); the ground key is withheld otherwise. */
  groundKey: PropTypes.bool,
  /** Whether the stand-down hatch is drawn for this window (big-seas plan F3). */
  stoodKey: PropTypes.bool,
  /** Whether big-seas chips are drawn (big-seas plan F2); the key is withheld otherwise. */
  seasKey: PropTypes.bool,
  /** The reader's sub-region picks for a shaped body (S5a); null draws none of the picks rows. */
  picks: PICKS_SHAPE,
};

LegendBarContent.propTypes = {
  windowUnscored: PropTypes.bool.isRequired,
  unscoredLineShown: PropTypes.bool.isRequired,
  unscoredLineText: PropTypes.node,
  colourKey: COLOUR_KEY_SHAPE,
};

LegendRampLabels.propTypes = { aurora: PropTypes.bool.isRequired, words: PropTypes.bool.isRequired };

LegendRampKey.propTypes = {
  aurora: PropTypes.bool.isRequired,
  words: PropTypes.bool.isRequired,
  eventType: PropTypes.string,
  unscored: PropTypes.bool.isRequired,
  unscoredText: PropTypes.node,
  ramp: RAMP_SHAPE.isRequired,
};

LegendGroundKeys.propTypes = {
  aurora: PropTypes.bool.isRequired,
  groundKey: PropTypes.bool.isRequired,
  picks: PICKS_SHAPE,
  stoodKey: PropTypes.bool.isRequired,
  seasKey: PropTypes.bool.isRequired,
};

LegendHandover.propTypes = { fraction: PropTypes.number.isRequired };

RingsToggle.propTypes = {
  enabled: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  reachMeasured: PropTypes.bool.isRequired,
};

LegendNotes.propTypes = {
  aurora: PropTypes.bool.isRequired,
  picks: PICKS_SHAPE,
  viewlineShown: PropTypes.bool.isRequired,
};

LegendPanelBody.propTypes = {
  ...BODY_PROP_TYPES,
  ramp: RAMP_SHAPE.isRequired,
  windowUnscored: PropTypes.bool.isRequired,
  unscoredLineShown: PropTypes.bool.isRequired,
  unscoredLineText: PropTypes.node,
};

MapLegendPanel.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  ...BODY_PROP_TYPES,
  /** The bar's ramp words and gradient (Fell F5f). */
  colourKey: COLOUR_KEY_SHAPE,
  /** The window on screen is not scored: the bar says so in place of the ramp. */
  windowUnscored: PropTypes.bool,
  unscoredLineShown: PropTypes.bool,
  unscoredLineText: PropTypes.node,
  /** The counts footer's props (without `srOnly`); null draws none. */
  countsProps: PropTypes.shape({}),
};
