import PropTypes from 'prop-types';
import RegionsJump from './RegionsJump.jsx';
import FiltersPopover from './FiltersPopover.jsx';

/**
 * The ranked spot list's button (glance-to-map-plan.md G1), the shell's own dialog. Drawn only with a shell to open
 * it; greyed (aria-disabled, never a dead hover) with the reason said where no card exists.
 */
function MapListButton({ reason, onPress }) {
  return (
    <>
      <button
        type="button"
        data-testid="map-list-button"
        className="wf-list-chip"
        aria-haspopup="dialog"
        aria-disabled={reason ? 'true' : undefined}
        aria-describedby={reason ? 'wf-map-list-why' : undefined}
        title={reason ?? undefined}
        onClick={reason ? undefined : onPress}
      >
        <span aria-hidden="true">&#9776; </span>
        List
      </button>
      {reason && <span id="wf-map-list-why" data-testid="map-list-why" className="sr-only">{reason}</span>}
    </>
  );
}

MapListButton.propTypes = {
  reason: PropTypes.string,
  onPress: PropTypes.func,
};

/** The colour key: a ramp from the low word to the high word. */
function MapHeatLegend({ colourKey }) {
  return (
    <div
      data-testid="wf-map-heat-legend"
      className="wf-map-key"
      role="img"
      aria-label={colourKey.label}
    >
      <span aria-hidden="true">{colourKey.low}</span>
      <span
        aria-hidden="true"
        data-testid="wf-map-heat-legend-ramp"
        className={colourKey.aurora ? 'wf-map-key-ramp wf-map-key-ramp-aurora' : 'wf-map-key-ramp'}
        style={{ background: colourKey.gradient }}
      />
      <span aria-hidden="true">{colourKey.high}</span>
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

MapHeatLegend.propTypes = {
  colourKey: COLOUR_KEY_SHAPE.isRequired,
};

/**
 * The toolbar cluster holds the unscored line and the colour key. A High-water row is unscored with no line to
 * show, so neither child renders: gate the box itself, never leave an empty bordered cluster.
 */
function MapToolbarCluster({ toolbar }) {
  const { heatOffered, unscoredLineShown, unscoredLineText, windowUnscored, colourKey } = toolbar;
  if (!heatOffered || !(unscoredLineShown || !windowUnscored)) return null;
  return (
    <div data-testid="wf-map-toolbar" className="wf-map-toolbar-cluster">
      {/* The ramp's key. "This event is not scored yet" REPLACES the key rather than sitting beside it. */}
      {unscoredLineShown && (
        <div data-testid="wf-map-heat-unscored" className="wf-map-key">
          {unscoredLineText}
        </div>
      )}
      {!windowUnscored && <MapHeatLegend colourKey={colourKey} />}
    </div>
  );
}

MapToolbarCluster.propTypes = {
  toolbar: PropTypes.shape({
    heatOffered: PropTypes.bool,
    unscoredLineShown: PropTypes.bool,
    unscoredLineText: PropTypes.node,
    windowUnscored: PropTypes.bool,
    colourKey: COLOUR_KEY_SHAPE,
  }).isRequired,
};

/**
 * MapView's desktop/tablet top-right chrome (code-quality-plan.md §4.1, Phase 2f-3): the region jump, the List
 * button, the toolbar cluster and the filters. MapView keeps the `!isMobile` gate at the call site; the phone
 * replaces this bar with the peek sheet's Layers section and mounts the two hosts itself.
 */
export default function MapTopRightChrome({ regionsJumpProps, filtersPopoverProps, list, toolbar }) {
  return (
    <div className="wf-map-chrome-tr" data-testid="wf-map-chrome-tr">
      <RegionsJump {...regionsJumpProps} />
      {list.offered && <MapListButton reason={list.reason} onPress={list.onPress} />}
      <MapToolbarCluster toolbar={toolbar} />
      <FiltersPopover {...filtersPopoverProps} />
    </div>
  );
}

MapTopRightChrome.propTypes = {
  regionsJumpProps: PropTypes.shape({}).isRequired,
  filtersPopoverProps: PropTypes.shape({}).isRequired,
  list: PropTypes.shape({
    offered: PropTypes.bool,
    reason: PropTypes.string,
    onPress: PropTypes.func,
  }).isRequired,
  toolbar: PropTypes.shape({}).isRequired,
};
