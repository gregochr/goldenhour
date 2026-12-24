import { useTideCues } from '../mapShape/useTideCues.jsx';
import { useTideUpsell } from '../mapShape/useTideUpsell.jsx';
import { useMapSpots } from '../mapShape/useMapSpots.jsx';
import { useMapBigSeas } from '../mapShape/useMapBigSeas.jsx';
import { useMapTopicData } from '../mapShape/useMapTopicData.jsx';
import { useMapTopics } from '../mapShape/useMapTopics.jsx';
import { useHighWaterExpiry } from '../mapShape/useHighWaterExpiry.jsx';
import { useTopicMarks } from '../mapShape/useTopicMarks.jsx';
import { useLegendRelease } from '../mapShape/useLegendRelease.jsx';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapOverlays({ baseOut, dataOut, frameOut, panelsOut, props }) {
  const { askMayOpenPlace, askSuperseded, pendingTopicAnnounce, rowPickOut } = panelsOut;
  const {
    askRefsOut, bounds_Out, clockStateOut, datesOut, dialogsOut, mapPaneRef, menusOut, nightOut,
  } = frameOut;
  const { askWindow, homeCoords, origin, reachById } = props;
  const {
    clearedForRow, doorStateOut, driveOverride, isMobile, palette, reachOut, scopeOut, selectedLocationName,
    setSelectedLocationName, setTopicAnnounce, topicAnnounce, windowStateOut, zoom,
  } = baseOut;
  const { eventsOut, fieldOut, ratingsOut, warningsOut } = dataOut;
  const tideCuesOut = useTideCues({ bounds_Out, eventsOut, isMobile, props, ratingsOut });
  const { tidePeekShown, tideViewBounds } = tideCuesOut;

  const upsellOut = useTideUpsell({
    askRefsOut, dialogsOut, eventsOut, isMobile, mapPaneRef, menusOut, props, selectedLocationName,
    setSelectedLocationName, tideCuesOut,
  });
  

  const spotsOut = useMapSpots({ bounds_Out, datesOut, fieldOut, props, ratingsOut, reachOut, tideCuesOut, windowStateOut });
  const { labelSpots } = spotsOut;

  const bigSeasOut = useMapBigSeas({ eventsOut, fieldOut, props, reachOut, spotsOut, zoom });
  const { askPickSpots, bigSeasChips } = bigSeasOut;

  const topicDataOut = useMapTopicData({ bigSeasOut, datesOut, eventsOut, nightOut, palette, props, scopeOut });
  

  const topicsOut = useMapTopics({
    clearedForRow, doorStateOut, eventsOut, pendingTopicAnnounce, props, ratingsOut, setTopicAnnounce,
    topicDataOut, upsellOut, windowStateOut,
  });

  const highWaterOut = useHighWaterExpiry({
    clockStateOut, datesOut, eventsOut, fieldOut, nightOut, pendingTopicAnnounce, props, setTopicAnnounce,
    topicAnnounce, topicsOut, windowStateOut,
  });

  const marksOut = useTopicMarks({
    askRefsOut, dialogsOut, doorStateOut, eventsOut, fieldOut, highWaterOut, isMobile, mapPaneRef, menusOut,
    pendingTopicAnnounce, props, ratingsOut, rowPickOut, spotsOut, tideCuesOut, topicDataOut, topicsOut,
    upsellOut, warningsOut,
  });
  const { topicChipProps, topicColumnShown, topicMarksDrawn } = marksOut;

  useLegendRelease({ mapPaneRef, marksOut, menusOut });

  /** The chosen pick, as the camera flies to it: `askWindow.nonce` is new on every choice. */
  const askSelectedSpot = askPickSpots.find((spot) => spot.askPick.selected) ?? null;
  const askSelection = askWindow && !askSuperseded && askSelectedSpot
    ? {
      lat: askSelectedSpot.lat,
      lng: askSelectedSpot.lng,
      nonce: askWindow.nonce,
      // A phone chip choice (the one that opens the pick's callout): the chip was on screen to be tapped,
      // so the camera stays where the reader has it — flying would only move a point already on screen.
      // `MapCallout`'s own one-shot pan keeps it above the place sheet, as for an ordinary chip.
      still: askWindow.callout === true && askMayOpenPlace,
    }
    : null;

  /**
   * The map "in force" for reach-MEASUREMENT purposes (D1, plan-to-map-doors-plan.md §3) — the
   * SAME precedence {@code driveMinutesFor} applies (`driveOverride` away,
   * `reachById` at home), computed once here and reused by `mapReachMeasured` below and by the
   * Regions menu's jump rows (`utils/mapJumpRows.js`), so there is exactly one place that
   * answers "which map is in force" (§1 #1 leak 1 — the jump list used to run its own second
   * precedence expression).
   */
  const activeDriveMap = driveOverride ?? reachById ?? null;

  /**
   * The ring labels' own {@code reachMeasured} — "a real drive time gated this screen's reach
   * lens" (§5.2), the same honesty rule the since-deleted {@code WindowRowFieldMap}'s ring labels apply.
   *
   * <p>⚠️ Read off the FULL {@code activeDriveMap} in force, never off {@code labelSpots} (map-tab-
   * v2-plan.md §3 P8 review, a confirmed finding): {@code labelSpots} is built from
   * {@code scopedVisibleLocations}, which the reader's own rating/subject/drive/dark-sky filters
   * narrow — so filtering away every measured location would flip this flag from true to false
   * while nothing about whether a drive time exists actually changed, and the ring label would
   * then silently swap from a duration back to a bare distance for a reason that has nothing to do
   * with reach honesty. "Was a drive time measured for this reader at all" is a fact about the
   * FETCH, not about which pins the filters currently allow through.
   *
   * <p><b>D1:</b> "the map in force has at least one finite `driveMinutes`", additionally gated on
   * `homeCoords` ONLY at home (the ring labels' own reason for the coordinate check — see
   * `hasHomeCoords` below). Under an away origin with a measured region-base matrix this must read
   * true even with no home postcode saved at all: the reader is planning from a base, not from
   * home, so a missing HOME coordinate says nothing about whether THIS screen's drives are
   * measured — the Filters popover's drive segment and the callout's duration wording must still
   * be offered.
   *
   * <p>Three "is home known" reads live within a few lines of each other and answer three DIFFERENT
   * questions on purpose — a future edit should reach for the right one rather than assume they are
   * interchangeable: the bare {@code Boolean(homeCoords)} here asks "is a postcode saved at all"
   * (short-circuited by `origin != null` first, so it only matters at home); `homeGeo` below is the
   * origin-GATED coordinate fed to the drawn geography; `hasHomeCoords` further down is a
   * shape-validity check on `homeGeo` specifically (`lat`/`lon` both present), for the Legend
   * toggle's presence and `CentreOnHomeControl`'s `actionable` reasoning it doc-mirrors.
   */
  const mapReachMeasured = Boolean(activeDriveMap)
    && Array.from(activeDriveMap.values()).some((entry) => Number.isFinite(entry?.driveMinutes))
    && (origin != null || Boolean(homeCoords));

  /**
   * The home-geography gate (D1, plan-to-map-doors-plan.md §3) — the HOME marker, the reach rings,
   * their labels and the legend's rings toggle draw ONLY at home. An away origin measures every
   * drive from its own base town, so a HOME dot and rings drawn round the reader's actual house
   * beside Keswick's drive times would be two origins' journeys on one screen — precisely what the
   * increment's origin rule forbids
   * (`docs/design/map-tab-v2/INCREMENT_plan_to_map_doors.md`: "origin changes every number").
   * The app has no coordinate to draw for an away base at all — `toOrigin` carries only
   * `{id, name, baseName}` (`utils/planOrigin.js`) — so "no marker" is the honest answer while
   * away, not a gap; O-D4 tracks adding one, for both tabs together, if base coordinates are ever
   * wired up.
   *
   * <p>{@code CentreOnHomeControl} deliberately keeps reading the RAW {@code homeCoords} prop, not
   * this — see its own doc block (O-D5): it ALSO takes `origin` directly (not `homeGeo`) so its ⌂
   * reads "Reset to My area" while away REGARDLESS of whether a postcode is saved, because its
   * action (`resetToMyArea`) already refits to the origin's own region rather than to literal home
   * and needs no home coordinate to do so.
   */
  const homeGeo = origin ? null : homeCoords;

  /**
   * Whether a real home COORDINATE exists FOR THIS SCREEN — the exact test `MapHeatLayer`'s
   * reach-ring paint and `MapLabels`' ring-label candidates both gate on (`homeGeo?.lat != null &&
   * homeGeo?.lon != null`), and what the Legend panel's rings toggle must gate its own PRESENCE on
   * too (adversarial review C4). Reads {@code homeGeo}, never the raw {@code homeCoords} prop
   * (D1) — so this is false under an away origin even when the reader HAS a saved postcode: the
   * marker and the rings are a home-ONLY feature, not a "postcode exists" one.
   * ⚠️ Deliberately NOT `heat?.hasHome` — that field answers a different question (the
   * roster/reach-matrix's own "is there a home for planning-area purposes" signal, which is what
   * `FiltersPopover`'s scope segment keys on) and can diverge from
   * whether a home COORDINATE itself has resolved — a toggle gated on the wrong one is exactly the
   * "control whose every press does nothing" the coherence rule elsewhere in this file already
   * bans, just for a different control.
   */
  const hasHomeCoords = homeGeo?.lat != null && homeGeo?.lon != null;

  return {
    activeDriveMap, askSelection, bigSeasChips, bigSeasOut, hasHomeCoords, homeGeo, labelSpots, mapReachMeasured,
    marksOut, spotsOut, tideCuesOut, tidePeekShown, tideViewBounds, topicChipProps, topicColumnShown,
    topicDataOut, topicMarksDrawn, topicsOut, upsellOut,
  };
}