import PropTypes from 'prop-types';
import ViewlineUpsellChip from './ViewlineUpsellChip.jsx';
import MapLegendPanel from './MapLegendPanel.jsx';
import { MapTopicSkyLines } from './MapTopicChips.jsx';

/** No whole-sky topic is on the phone's corner. */
const NO_SKY_CHIPS = [];

/** The legend bar and its popover. */
function BottomLeftLegend({ legend }) {
  return (
    <MapLegendPanel
      open={legend.open}
      onOpenChange={legend.onOpenChange}
      handoverFraction={legend.handoverFraction}
      ringsEnabled={legend.ringsEnabled}
      onToggleRings={legend.onToggleRings}
      hasHome={legend.hasHome}
      reachMeasured={legend.reachMeasured}
      variant={legend.variant}
      viewlineShown={legend.viewlineShown}
      groundKey={legend.groundKey}
      ruledOutPainted={legend.ruledOutPainted}
      seasKey={legend.seasKey}
      nightSurface={legend.nightSurface}
      // Sub-regions S5a: the picks rows and note, for a shaped body only, and only while the veil and
      // outline are actually drawn (the land clip is live below LAND_CLIP_MAX_ZOOM).
      picks={legend.picks}
      words={legend.words}
      eventType={legend.eventType}
      colourKey={legend.colourKey}
      windowUnscored={legend.windowUnscored}
      unscoredLineShown={legend.unscoredLineShown}
      unscoredLineText={legend.unscoredLineText}
      countsProps={legend.countsProps}
    />
  );
}

BottomLeftLegend.propTypes = {
  legend: PropTypes.shape({
    open: PropTypes.bool,
    onOpenChange: PropTypes.func,
    handoverFraction: PropTypes.number,
    ringsEnabled: PropTypes.bool,
    onToggleRings: PropTypes.func,
    hasHome: PropTypes.bool,
    reachMeasured: PropTypes.bool,
    variant: PropTypes.string,
    viewlineShown: PropTypes.bool,
    groundKey: PropTypes.bool,
    ruledOutPainted: PropTypes.bool,
    seasKey: PropTypes.bool,
    nightSurface: PropTypes.bool,
    picks: PropTypes.any,
    words: PropTypes.bool,
    eventType: PropTypes.string,
    colourKey: PropTypes.shape({}),
    windowUnscored: PropTypes.bool,
    unscoredLineShown: PropTypes.bool,
    unscoredLineText: PropTypes.node,
    countsProps: PropTypes.shape({}),
  }).isRequired,
};

/** Whether any of the things that belong in the corner is showing. */
function cornerOccupied({
  isMobile, heatOffered, viewlineUpsell, topicSky, layerNote,
}) {
  return Boolean(layerNote) || viewlineUpsell.show || (heatOffered && !isMobile) || topicSky.length > 0;
}

/**
 * The map's bottom-left chrome column, moved verbatim out of {@code MapView} (code-quality-plan.md §4.1,
 * Phase 2f-2): the viewline offer and the legend bar (Fell F5f; its popover opens above it).
 *
 * <p>Bottom-left chrome (map-tab-v2-plan.md §3 P10) — the LITE viewline-upsell chip and the legend bar
 * STACK here rather than one suppressing the other. ⚠️ They are NOT mutually exclusive:
 * {@code showViewlineUpsell} is keyed on {@code liteAlert}'s ALERT LEVEL (a background poll, live
 * regardless of which event type is on screen), while the legend is keyed on {@code heatOffered}
 * — and a LITE reader can never enter aurora mode in the first place ({@code viewlineEnabled} is
 * PRO/ADMIN-only), so an alert can fire while a LITE reader sits on an ordinary Heat-view sunset. Both are plain
 * flex children of ONE positioned wrapper — neither carries its own {@code absolute} placement — so they can only
 * ever stack with a gap, never overlap.
 *
 * <p>The tide strip and the tide upsell popover used to be the column's last children; they moved to the toolbar's
 * Tide button (`MapToolbar.jsx`, Fell F5f).
 *
 * @param {object} props
 * @param {boolean} props.isMobile phone layout (the legend is the peek sheet's Layers section there)
 * @param {object} props.chromeBlRef ref for the wrapper div
 * @param {object} props.mapPaneRef the map pane root, for focus returns
 * @param {boolean} props.heatOffered the legend bar is on offer
 * @param {object} props.legend legend bar props
 * @param {object} props.viewlineUpsell {show, onDismiss} for the viewline offer chip
 * @param {Array<object>} [props.topicSky] the whole-sky topics that are on, on the PHONE only (Fell F5j T3: it has no
 *        legend here, so their short lines join this stack, stacking up from the peek sheet's resting top; the desktop
 *        and tablet draw them under the toolbar instead)
 * @param {?React.ReactNode} [props.layerNote] the note for map layers that failed to load (`MapLayerNote`), first in
 *        the column so it sits above everything else in it
 * @returns {JSX.Element|null} the column, or null while nothing belongs in the corner
 */
export default function MapBottomLeftChrome({
  isMobile, chromeBlRef, mapPaneRef, heatOffered, legend, viewlineUpsell, topicSky = NO_SKY_CHIPS, layerNote = null,
}) {
  if (!cornerOccupied({
    isMobile, heatOffered, viewlineUpsell, topicSky, layerNote,
  })) return null;
  return (
    <div ref={chromeBlRef} className="wf-map-chrome-bl" data-testid="wf-map-chrome-bl" data-map-obstacle="box">
      {layerNote}
      {viewlineUpsell.show && (
        <ViewlineUpsellChip onDismiss={viewlineUpsell.onDismiss} mapPaneRef={mapPaneRef} />
      )}
      {isMobile && <MapTopicSkyLines chips={topicSky} short />}
      {heatOffered && !isMobile && <BottomLeftLegend legend={legend} />}
    </div>
  );
}

MapBottomLeftChrome.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  chromeBlRef: PropTypes.oneOfType([PropTypes.func, PropTypes.shape({ current: PropTypes.any })]),
  mapPaneRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  heatOffered: PropTypes.bool,
  legend: PropTypes.shape({}).isRequired,
  viewlineUpsell: PropTypes.shape({
    show: PropTypes.bool,
    onDismiss: PropTypes.func,
  }).isRequired,
  topicSky: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string })),
  layerNote: PropTypes.node,
};
