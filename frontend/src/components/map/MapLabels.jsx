import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import MapChipTooltip from './MapChipTooltip.jsx';
import useChipTipPosition from '../../hooks/useChipTipPosition.js';
import { BigSeasTipLines } from './BigSeasChip.jsx';
import { useFavourites } from '../../context/FavouritesContext.jsx';
import {
  chromeRootOf, favouritesStarKey, plannedNamesKey, labelProps, OUTSIDE_PICKS_WORDS, visibleSpots,
} from '../../utils/mapLabelLayout.js';
import MapLabelLayer, { ChipTipLines } from './MapLabelLayer.jsx';
import { useLabelEngine, useLabelHover, useLabelPane } from './mapLabelHooks.js';

/**
 * What a place the server marked {@code gated} is called on its chip and in its tooltip (sub-regions S5a).
 * Defined in `utils/mapLabelLayout.js`, re-exported here under its old name.
 */
export { OUTSIDE_PICKS_WORDS };

/**
 * What the phone's peek sheet always leaves clear at the top of the frame, in px — the window pill
 * ({@code top: 10px; height: 44px}) plus its margins. The sheet's own CSS clamps to
 * {@code calc(100% - 64px)}; the {@code bottomInset} obstacle is clamped to the same figure
 * (`askPeekCss.test.js` reads this declaration).
 */
const PEEK_PILL_CLEARANCE = 64;

/**
 * The Map tab's HTML label layer (map-tab-v2-plan.md §3 P8,
 * `docs/design/map-tab-v2/README.md` §6 "Labels — placement and density") — home marker, reach
 * ring labels, region names and location chips, placed by one greedy pass in priority order and
 * re-run through the same rAF-guarded cadence the field paints on.
 *
 * <h2>Why this is a Leaflet PANE host, exactly like {@code MapHeatLayer}</h2>
 *
 * <p>Labels are positioned in CONTAINER pixel coordinates (`map.latLngToContainerPoint`), so the
 * layer has to be glued to the container origin the same way the field's canvas is — a Leaflet
 * pane is translated during a drag, and {@code L.DomUtil.setPosition} on this layer's own root
 * cancels that translation every paint, exactly like {@code MapHeatLayer}'s canvas.
 *
 * <h2>Two-pass measure-then-place, the since-deleted {@code WindowRowFieldMap} pattern generalised</h2>
 *
 * <p>A label's box depends on its own rendered text (a font that may not have loaded, a name of
 * unknown length), so it cannot be computed before the browser lays it out. Every candidate is
 * therefore rendered once, off-screen, to measure; a {@code useLayoutEffect} reads the real
 * {@code offsetWidth}/{@code offsetHeight} off refs, runs {@code utils/mapLabels.placeLabelPass}
 * (the Map tab's own ladder, `labelPlacement.js`'s {@code MAP_NUDGES}/{@code mapDxOffsets}), and
 * commits the result to state — which is what the SECOND render actually positions. This is a
 * LAYOUT effect rather than a passive one for the same reason the since-deleted {@code WindowRowFieldMap}'s is: an
 * ordinary effect would let the off-screen pass paint first, and every label would visibly fly in
 * from {@code left:-9999px} on every repaint.
 *
 * <h2>Obstacles are read from the live chrome DOM, not threaded as props</h2>
 *
 * <p>{@code obstacleSelector()} (`utils/mapLabelPlacement.js`) matches the testids the P7 chrome already carries
 * ({@code wf-map-chrome-tl}/{@code -tr}, the counts footer, and the two menus that can be open at
 * once) — queried from {@code map.getContainer().parentElement}, the SAME wrapper `MapView`
 * already renders both the Leaflet container and the chrome siblings into, so no extra ref needs
 * threading down from `MapView` for this to work.
 *
 * <h2>Re-placed on the SAME rAF-guarded cadence as the field, never a second listener storm</h2>
 *
 * <p>A dedicated {@code move zoom viewreset resize} → throttled repaint, {@code moveend zoomend}
 * → immediate settle pair, mirroring {@code MapHeatLayer}'s own event names and throttle-vs-debounce
 * split exactly — a SEPARATE subscription rather than a shared callback, because this layer's
 * paint touches no canvas and shares no measurement with the field's hook-based host.
 *
 * @param {object}   props
 * @param {Array<{name: string, lat: number, lng: number, rid: string, rating: ?number,
 *   bortleClass: ?number, driveMinutes: ?number}>} props.spots the filtered pool for the CURRENT
 *   window — the same "named" pool `MapView` already derives (§4.5's
 *   `scopedVisibleLocations`), joined with the current window's rating
 * @param {?{lat: number, lon: number}} [props.homeCoords] the saved home postcode, or null
 * @param {boolean}  [props.rings] the reach-rings toggle — SAME state `MapHeatLayer` reads, so the
 *   canvas circles and their labels can never disagree about being on or off
 * @param {boolean}  [props.reachMeasured] whether a real drive time gates this screen's reach lens
 *   — ring labels state a duration only when true, a plain distance otherwise (§5.2's honesty
 *   rule, the same one the since-deleted `WindowRowFieldMap`'s own ring labels apply)
 * @param {?string}  [props.selectedName] the selected location's name — always chipped
 * @param {?Function} [props.onSelect] called with a location's name on chip click — the caller
 *   wires this to `selectMapLocation` (selection, which opens the callout)
 * @param {?Function} [props.onSelectAskPick] called with a pick's RANK when its chip is pressed (Ask
 *   PhotoCast, F3) — a pick chip chooses the answer's card, never the location itself. (On a phone the
 *   caller's handler also asks for the pick's callout to open once the window has followed:
 *   `MapView.handleSelectAskPick`, docs/engineering/phone-pick-callout-plan.md; this layer only reports
 *   the press.) A spot is a pick by carrying {@code askPick}; without this prop a pick chip falls back
 *   to {@code onSelect}
 * @param {string|function} [props.eventLabel] the active EV row's label+time (or a function of the hovered spot
 *   giving it, while a place is selected), for the hover tooltip's
 *   "event" line (e.g. "Sunset · Tonight 19:58")
 * @param {number}   [props.bottomInset] the height in px of a surface standing over the frame's bottom
 *   edge that is NOT in the DOM list above — the phone's peek sheet, while an answer's picks are on the
 *   map (F4). Seeded as one more obstacle, from the sheet's TARGET height rather than its live rect
 *   (which, mid-transition, is neither where it was nor where it is going), and re-placed when it
 *   changes. 0 — the default, and what every other caller gets — seeds nothing. The pick the sheet
 *   would hide is the failure: a numbered card with its marker under the minimised line is worse than one
 *   shifted a little. Without the answer the sheet stays what it has always been to this layer, a
 *   thing a label may sit under
 * @param {number|string} [props.chromeKey] a repaint key for the TWO chrome groups the placer reads as
 *   obstacles: `MapView` passes `${tl}.${bl}`, the nonces `useChromeTlHeight` and `useChromeBlHeight`
 *   bump whenever the top-left group's (the topic chips row growing, a sky-wide line, a wrapped row) or
 *   the bottom-left stack's (the four-day strip opening or collapsing, the tide strip, the legend chip)
 *   published height changes. This layer repaints only on map move, zoom and resize or on a prop change,
 *   so a group that grew under labels already placed would otherwise leave them under it; a change of
 *   this key re-runs placement
 */
export default function MapLabels(props) {
  const {
    spots: allSpots, standRegions, homeCoords, rings, reachMeasured, selectedName, onSelect, onSelectAskPick, eventLabel,
    bottomInset, chromeKey, rampHex, words = false, eventType, omitUnrated, bigSeasChips, regionPicks, stoodPlaces, warnCovered, warnRegions, markOnlySpots, plannedNames,
  } = labelProps(props);
  const map = useMap();
  const favourites = useFavourites(); // the ★ marks
  const spots = useMemo(() => visibleSpots(allSpots, omitUnrated), [allSpots, omitUnrated]);
  const pane = useLabelPane(map);

  /** The candidate lists for the CURRENT paint — pure data, no DOM measurement yet. */
  const [frame, setFrame] = useState(null);
  /** {frame, placed: Map<key, box>} once the measure-then-place pass has run for THIS frame. */
  const [placement, setPlacement] = useState(null);
  /**
   * The hovered chip's NAME — never the spot object, which is resolved afresh on every render
   * (`useLabelHover`). ⚠️ Storing the object was a defect: the tooltip printed that snapshot's rating beside
   * the LIVE {@code eventLabel}, so a reader who rested the pointer on a chip and stepped the window with the
   * keyboard read the old window's star under the new window's name. And a chip that UNMOUNTED under the
   * pointer left its tooltip hanging over nothing, since a removed node gets no {@code mouseleave} either.
   */
  const [hoverName, setHoverName] = useState(null);
  /** The hovered big-seas chip's location id (its own card, same rule as {@code hoverName}). */
  const [hoverSeasId, setHoverSeasId] = useState(null);
  const tipPosition = useChipTipPosition(map);

  const { attachRoot, nodes } = useLabelEngine({
    map,
    pane,
    frame,
    setFrame,
    placement,
    setPlacement,
    starKey: favouritesStarKey(favourites),
    plannedKey: plannedNamesKey(props.plannedNames),
    bottomInset,
    pillClearance: PEEK_PILL_CLEARANCE,
    chromeKey,
    warnRegions,
    selectedName,
    paintInputs: {
      spots, standRegions, stoodPlaces, homeCoords, rings, reachMeasured, bigSeasChips, warnCovered, markOnlySpots, words, eventType },
  });

  const isMeasured = placement?.frame === frame;
  const tip = useLabelHover({
    frame, spots, hoverName, hoverSeasId, setHoverName, setHoverSeasId, tip: tipPosition,
  });

  if (!pane || !frame) return null;

  const labelLayer = createPortal(
    <div
      ref={attachRoot}
      className="wf-maplab-layer"
      data-testid="map-labels"
      data-placed={isMeasured ? 'true' : undefined}
    >
      <MapLabelLayer
        frame={frame}
        isMeasured={isMeasured}
        placement={placement}
        nodes={nodes}
        favourites={favourites}
        tip={tip}
        selectedName={selectedName}
        /* An answer's picks are on this map: everything that is not one steps back. */
        askActive={spots.some((spot) => spot.askPick)}
        warnCovered={warnCovered}
        plannedNames={plannedNames}
        regionPicks={regionPicks}
        warnRegions={warnRegions}
        rampHex={rampHex} words={words} eventType={eventType}
        onSelect={onSelect}
        onSelectAskPick={onSelectAskPick}
      />
    </div>,
    pane,
  );

  // The hover tooltip is a SEPARATE portal, deliberately not a sibling inside the layer above.
  // `.leaflet-map-pane` carries a CSS `transform` (Leaflet's own panning mechanism), and a transformed ancestor
  // establishes a stacking context — every z-index inside it, including this layer's own pane at 650, can only
  // be compared against OTHER descendants of that SAME transformed ancestor. The tooltip's declared z-index of
  // 1400 (index.css's own ladder: "chrome 1100 / callout 1350 / tooltip 1400 / menus 1500") is therefore inert
  // while it lives inside `pane`: real, on-screen chrome at 1100 would still paint OVER it. Portalling to the
  // chrome wrapper — `map.getContainer().parentElement`, the SAME node `MapView` renders both the Leaflet
  // container and the chrome siblings into — puts the tooltip in that outer stacking context instead.
  const chromeRoot = chromeRootOf(map);
  return (
    <>
      {labelLayer}
      {tip.hover && chromeRoot && (
        <MapChipTooltip container={chromeRoot} attach={tipPosition.attach}>
          <ChipTipLines hover={tip.hover} eventLabel={eventLabel} words={words} eventType={eventType} />
        </MapChipTooltip>
      )}
      {tip.hoverSeas && chromeRoot && (
        <MapChipTooltip container={chromeRoot} attach={tipPosition.attach} kind="big-seas">
          <BigSeasTipLines item={tip.hoverSeas} />
        </MapChipTooltip>
      )}
    </>
  );
}

MapLabels.propTypes = {
  /**
   * For a body the server shaped by the reader's picks only (sub-regions S5a-2): each region's count of
   * sub-regions the reader holds, by region name. Adds a third line to every ordinary region label ("{n}
   * sub-regions picked", or "outside your sub-regions" at none); a stood-down label keeps its two lines.
   * Null (every Pro, Admin and flag-off reader) draws the labels exactly as before.
   */
  regionPicks: PropTypes.instanceOf(Map),
  /** The places planned for the window on screen (plan-a-shoot-plan.md §4): their labels carry ✓. */
  plannedNames: PropTypes.instanceOf(Set),
  /**
   * The warnings on screen as lines per region name ({@code regionWarningLines}): each covered region's label gets a
   * line per warning, a text chip and "9 of 31 places" (weather-warnings-plan.md section 17, WG1). Null: none.
   */
  warnRegions: PropTypes.instanceOf(Map),
  /**
   * While a Met Office warning's places are picked out (the warning lens, weather-warnings-plan.md section 16.6): the
   * names of the places inside it. Every chip then carries {@code data-warn="in"|"out"} and a faded one's accessible
   * name ends ", not in this warning"; stood places inside it are offered outside the label budget. Null (the
   * default) draws every chip as it always was, with no attribute.
   */
  warnCovered: PropTypes.instanceOf(Set),
  /**
   * The big-seas chips to draw (big-seas plan F2, {@code bigSeasChipItems} minus the Ask picks and the
   * selection): placed between the regions and the ordinary chips, each REPLACING that place's
   * ordinary chip. Default none.
   */
  bigSeasChips: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    locationId: PropTypes.number.isRequired,
    name: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    lat: PropTypes.number.isRequired,
    lng: PropTypes.number.isRequired,
    heightM: PropTypes.number.isRequired,
    ringed: PropTypes.bool,
  })),
  /**
   * The regions whose label reads "stood down · cause" (big-seas plan F3, `standDownRegions`'
   * output): each replaces that region's ordinary label. Default none.
   */
  standRegions: PropTypes.arrayOf(PropTypes.shape({
    rid: PropTypes.string.isRequired,
    cause: PropTypes.string.isRequired,
    points: PropTypes.arrayOf(PropTypes.shape({
      lat: PropTypes.number,
      lng: PropTypes.number,
      rid: PropTypes.string,
    })).isRequired,
  })),
  /**
   * The places this window stood down for the weather (`useMapRatings`'s `stoodPlaces`): each named by a muted
   * "stood down · cause" label from zoom 11.2, never scored, placed last. Pre-sorted by drive time then
   * name. Default none.
   */
  stoodPlaces: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    lat: PropTypes.number.isRequired,
    lng: PropTypes.number.isRequired,
    reason: PropTypes.string,
    driveMinutes: PropTypes.number,
  })),
  /**
   * Places only Big seas marks that no label spot names (`markOnlySpotsFor`): each is drawn as badges alone when no
   * big-seas chip is placed for it, and is never a chip. Default none.
   */
  markOnlySpots: PropTypes.arrayOf(PropTypes.shape({
    name: PropTypes.string.isRequired,
    lat: PropTypes.number,
    lng: PropTypes.number,
    topicMarks: PropTypes.array,
  })),
  /** A `(score) => '#rrggbb'` for the chip swatch; defaults to the shared ramp (aurora passes its own). */
  rampHex: PropTypes.func.isRequired,
  /** Whether the window's ratings are told in words ({@code speaksWords}); false on a past window. */
  words: PropTypes.bool,
  /** The window on screen's kind: whether it has a Standout. */
  eventType: PropTypes.string,
  /** Aurora only: spots with no rating get no chip (an Ask pick is always kept). Default false. */
  omitUnrated: PropTypes.bool,
  spots: PropTypes.arrayOf(PropTypes.shape({
    name: PropTypes.string.isRequired,
    lat: PropTypes.number.isRequired,
    lng: PropTypes.number.isRequired,
    rid: PropTypes.string.isRequired,
    rating: PropTypes.number,
    /** Outside the reader's sub-regions (the server's `gated`, S5a): a small cross, no star. */
    gated: PropTypes.bool,
    bortleClass: PropTypes.number,
    driveMinutes: PropTypes.number,
    /** Bundle rev 2's tide-chip tweak — true when THIS window's water lands on the light here.
     * Carried on every spot (`useMapSpots`' {@code spotOf}) but no longer read by THIS component — the
     * chip's glyph/ring/tiebreak/tooltip all moved onto `tideTier` below (tide-window-plan.md §3
     * T4 item 2, §5 #3); the fact survives only inside the served `tideFitPhrase`'s offset clause. */
    onTheLight: PropTypes.bool,
    /** The formatted "HW 19:52 · 36m before sunset" phrase — see `onTheLight`'s own note; unused
     * here for the same reason. */
    nearestSolarOffsetPhrase: PropTypes.string,
    /** The served preference-axis tier (tide-window-plan.md §3 T4) — null for "not a coastal slot
     * with a served tide state" (inland, or no stored extremes near this event), never a drawn
     * claim either way. */
    tideTier: PropTypes.oneOf(['match', 'miss']),
    /** Only meaningful (and only read) alongside `tideTier: 'miss'` — null when a wanted set
     * straddles the served state, drawing the plain wave rather than guessing a direction. */
    tideShortfall: PropTypes.oneOf(['HIGHER', 'LOWER']),
    /** The served state at the light this window (tide-window-plan.md §4 #21) — read only
     * alongside `tideTier: 'match'`, to letter the glyph with the water it matched. */
    tideState: PropTypes.oneOf(['HIGH', 'MID', 'LOW']),
    /** Whether that water is timed to the light; false draws no letter and claims no landing. */
    tideTimed: PropTypes.bool,
    /** The formatted fit phrase for EITHER tier — the tooltip's third line reads this alongside
     * `tideTier`, never `nearestSolarOffsetPhrase`. */
    tideFitPhrase: PropTypes.string,
    /** Whether the light was assessed for this window (a sky or combined rating exists) — decides
     * the miss heading's wording; see {@code tideTierHeading}. */
    tideAssessed: PropTypes.bool,
    /** The reader's own outcome rating for this spot in the PAST window on screen (outcome-rating-plan
     * .md §2 #6): {@code 1..5}, or {@code 'NOT_SEEN'}. Null/absent on a served window and for a spot
     * the reader has not rated — the badge is drawn only when this is set. */
    myRating: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    /** The topics marking the place (selection order): offered first, exempt from `omitUnrated`, not dimmed. */
    topicMarks: PropTypes.arrayOf(PropTypes.shape({
      type: PropTypes.string.isRequired,
      name: PropTypes.string,
      detail: PropTypes.string,
    })),
    /** The place is inside the picked-out warning: offered outside the label budget, as a marked place is. */
    warnIn: PropTypes.bool,
    /** With {@code topicMarks}: the spot was appended because the reader's filters had dropped it. */
    topicMarkAdded: PropTypes.bool,
    /** Ask PhotoCast's pick (F3) — the answer's own facts for the pick's window, which the chip
     * draws instead of the window on screen's. Absent for every ordinary spot. */
    askPick: PropTypes.shape({
      rank: PropTypes.number.isRequired,
      shortWindow: PropTypes.string,
      rating: PropTypes.number,
      verdict: PropTypes.string,
      label: PropTypes.string,
      selected: PropTypes.bool,
      /** Every rank the place won, in order — present only when it won more than one pick. */
      ranks: PropTypes.arrayOf(PropTypes.number),
      /** With {@code ranks}: which of them is chosen, or null. */
      selectedRank: PropTypes.number,
      /** The pick's own kind, not the window's on screen: its mark's green and Standout follow it. */
      eventType: PropTypes.string,
    }),
  })).isRequired,
  homeCoords: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
  rings: PropTypes.bool,
  reachMeasured: PropTypes.bool,
  selectedName: PropTypes.string,
  onSelect: PropTypes.func,
  onSelectAskPick: PropTypes.func,
  eventLabel: PropTypes.oneOfType([PropTypes.string, PropTypes.func]),
  bottomInset: PropTypes.number,
  chromeKey: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
};
