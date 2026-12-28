import PropTypes from 'prop-types';
import Caret from '../shared/Caret.jsx';
import TopicIcon from './TopicIcon.jsx';
import { GuideWhy } from '../guide/GuideLink.jsx';
import { picksNoteText } from '../../utils/pickGeography.js';
import { SubRegionActionButton } from '../subregions/SubRegionActions.jsx';
import MarkKey from './MarkKey.jsx';
import { TIDE_AUTO_HINT } from '../../utils/verdictSentences.js';

const TIDE_MODES = [['auto', 'Auto'], ['always', 'Always'], ['off', 'Off']];

const TIDE_ROW_PROP_TYPES = {
  locked: PropTypes.bool.isRequired,
  mode: PropTypes.oneOf(['auto', 'always', 'off']).isRequired,
  onModePress: PropTypes.func.isRequired,
};

const COLOUR_KEY_PROP_TYPE = PropTypes.shape({
  label: PropTypes.string,
  low: PropTypes.node,
  high: PropTypes.node,
  gradient: PropTypes.string,
  aurora: PropTypes.bool,
});

/**
 * The Layers Tide Auto/Always/Off segment. A locked (LITE) reader's saved mode is not in force, so
 * no button is drawn pressed or `.on` and each is really `disabled`.
 */
function TideSegment({ locked, mode: savedMode, onModePress }) {
  const shownTideMode = locked ? null : savedMode;
  return (
    <div className="wf-seg" role="group" aria-label="Tide">
      {TIDE_MODES.map(([mode, label]) => (
        <button
          key={mode}
          type="button"
          data-testid={`wf-map-peek-tide-mode-${mode}`}
          aria-pressed={shownTideMode === mode}
          disabled={locked}
          onClick={() => onModePress(mode)}
          className={`wf-seg-btn${shownTideMode === mode ? ' on' : ''}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

TideSegment.propTypes = TIDE_ROW_PROP_TYPES;

/** The Regions and Filters rows: each opens the sheet its chip-hidden host (mounted outside the peek body) draws. */
function LayersTriggers({ filterActiveCount, onOpenRegions, onOpenFilters }) {
  return (
    <>
      <button
        type="button"
        data-testid="wf-map-peek-lay-regions"
        className="wf-map-peek-lay-row wf-map-peek-lay-trigger"
        onClick={onOpenRegions}
      >
        <span className="wf-map-peek-lay-label">Regions</span>
        <Caret />
      </button>
      <button
        type="button"
        data-testid="wf-map-peek-lay-filters"
        className="wf-map-peek-lay-row wf-map-peek-lay-trigger"
        onClick={onOpenFilters}
      >
        <span className="wf-map-peek-lay-label">
          Filters{filterActiveCount > 0 && ` (${filterActiveCount})`}
        </span>
        <Caret />
      </button>
    </>
  );
}

LayersTriggers.propTypes = {
  filterActiveCount: PropTypes.number.isRequired,
  onOpenRegions: PropTypes.func.isRequired,
  onOpenFilters: PropTypes.func.isRequired,
};

/**
 * The persisted Tide mode row and, for a reader who can use it, its hint (map-mobile-sheet-plan.md §3 M5 task 4) —
 * Auto is the default (never-chosen server value), Always/Off override it. The segment moves at once
 * (`saveTideMode` sets `mapTideMode` synchronously); a failed save is announced through the tab's one status region.
 */
function LayersTide({ locked, mode, onModePress }) {
  const segment = <TideSegment locked={locked} mode={mode} onModePress={onModePress} />;
  return (
    <>
      <div className="wf-map-peek-lay-row wf-map-peek-lay-tide-row">
        <span className="wf-map-peek-lay-label">Tide</span>
        {locked ? (
          <div className="wf-lens-controls">
            <div
              data-testid="wf-map-peek-tide-mode-wrap"
              className="wf-map-peek-tide-seg-wrap wf-lens-locked"
            >
              {segment}
            </div>
            <span data-testid="wf-map-peek-tide-mode-upsell" className="wf-lens-pro">Pro</span>
          </div>
        ) : segment}
      </div>
      {!locked && (
        <p data-testid="wf-map-peek-tide-hint" className="wf-map-peek-tide-hint">
          {TIDE_AUTO_HINT}
        </p>
      )}
    </>
  );
}

LayersTide.propTypes = TIDE_ROW_PROP_TYPES;

/** The heat field's rows: the unscored line, then the colour key, each on its own gate. */
function LayersHeatKey({ heatOffered, unscoredLineShown, unscoredLineText = null, windowUnscored, colourKey }) {
  return (
    <>
      {heatOffered && unscoredLineShown && (
        <div data-testid="wf-map-peek-heat-unscored" className="wf-map-peek-lay-row">
          <span className="wf-map-peek-lay-label">{unscoredLineText}</span>
        </div>
      )}
      {heatOffered && !windowUnscored && (
        <div
          data-testid="wf-map-peek-legend"
          className="wf-map-peek-lay-row"
          role="img"
          aria-label={colourKey.label}
        >
          <span className="wf-map-peek-lay-label">Legend</span>
          <span className="wf-map-peek-legend-scale">
            <span aria-hidden="true">{colourKey.low}</span>
            <span
              aria-hidden="true"
              data-testid="wf-map-peek-legend-ramp"
              className={colourKey.aurora ? 'wf-map-key-ramp wf-map-key-ramp-aurora' : 'wf-map-key-ramp'}
              style={{ background: colourKey.gradient }}
            />
            <span aria-hidden="true">{colourKey.high}</span>
          </span>
        </div>
      )}
    </>
  );
}

LayersHeatKey.propTypes = {
  heatOffered: PropTypes.bool.isRequired,
  unscoredLineShown: PropTypes.bool.isRequired,
  unscoredLineText: PropTypes.string,
  windowUnscored: PropTypes.bool.isRequired,
  colourKey: COLOUR_KEY_PROP_TYPE.isRequired,
};

/**
 * Sub-regions S5a-2: the desktop legend is not mounted on the phone, so a shaped body's key (the grey
 * "outside your sub-regions" swatch with its Pro pill, the dashed "your sub-regions" row) and its
 * note live here, in the Layers section that already carries the colour key and the ground key.
 * Not a door: the pill is a label. Unshaped phones draw nothing new.
 */
function LayersPicks({ legendPicks }) {
  return (
    <>
      <div data-testid="wf-map-peek-picks" className="wf-map-peek-lay-row">
        <span className="wf-map-peek-lay-label">Your sub-regions</span>
        <span className="wf-legend-ground">
          <span className="wf-legend-ground-item" data-testid="wf-map-peek-picks-outside">
            <i aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-outside" />
            outside your sub-regions
            <span className="wf-lens-pro">Pro</span>
            <GuideWhy section="subRegions" testId="guide-why-outside" />
          </span>
          {legendPicks.allowed > 0 && (
            <span className="wf-legend-ground-item" data-testid="wf-map-peek-picks-yours">
              <i aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-picks" />
              your sub-regions
            </span>
          )}
        </span>
      </div>
      <p data-testid="wf-map-peek-picks-note" className="wf-map-peek-tide-hint">
        {picksNoteText(legendPicks)}
      </p>
      {legendPicks.allowed === 0 && (
        <SubRegionActionButton className="wf-btn wf-btn--secondary" testId="wf-map-peek-picks-action" />
      )}
    </>
  );
}

LayersPicks.propTypes = {
  legendPicks: PropTypes.shape({ allowed: PropTypes.number, total: PropTypes.number }).isRequired,
};

/**
 * The ground key (thin-sample plan F4), solar and rated windows only: the hatch is
 * not drawn on a night or an unscored window, so neither is its key. Big-seas plan F3: the row also
 * opens for a stand-down hatch, on a whole-window stand-down (`windowUnscored`), each item on its own gate.
 */
function LayersGround({ heatOffered, windowUnscored, standDownCount }) {
  return (
    <div data-testid="wf-map-peek-ground" className="wf-map-peek-lay-row">
      <span className="wf-map-peek-lay-label">Ground</span>
      <span className="wf-legend-ground">
        {heatOffered && !windowUnscored && (
          <>
            <span className="wf-legend-ground-item">
              <i aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-hatch" />
              not rated yet
            </span>
            <span className="wf-legend-ground-item">
              <i aria-hidden="true" className="wf-legend-swatch" />
              no places
            </span>
          </>
        )}
        {standDownCount > 0 && (
          <span data-testid="wf-map-peek-standdown" className="wf-legend-ground-item">
            <i aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-standdown" />
            stood down by the weather
          </span>
        )}
      </span>
    </div>
  );
}

LayersGround.propTypes = {
  heatOffered: PropTypes.bool.isRequired,
  windowUnscored: PropTypes.bool.isRequired,
  standDownCount: PropTypes.number.isRequired,
};

/** The big-seas key (big-seas plan F2), while chips are drawn. */
function LayersBigSeas() {
  return (
    <div data-testid="wf-map-peek-bigseas" className="wf-map-peek-lay-row">
      <span className="wf-map-peek-lay-label">Big seas</span>
      <span className="wf-legend-ground">
        <span className="wf-legend-ground-item">
          <i aria-hidden="true" className="wf-legend-swatch-seas">
            <TopicIcon type="BIG_SEAS" className="wf-topic-ico-inline" />
          </i>
          waves onto a pier or lighthouse at high water &middot; ringed when high water is on the light
        </span>
      </span>
    </div>
  );
}

/**
 * The Layers section's body: the two door rows, the Tide mode, then the keys. Rendered only while
 * the Layers section is open (the peek sheet unmounts it otherwise).
 *
 * @param {object} props
 * @param {object} props.layers the keys' own inputs (`filterActiveCount`, `heatOffered`, the unscored line, the
 *   colour key, `bigSeasShown`, `legendPicks`, the mode flags, `words`, `eventType`, `stoodPoints`)
 * @param {{locked: boolean, mode: string, onModePress: Function}} props.tide the Tide mode row
 * @param {Function} props.setOpenMapMenu opens the Regions (`'jump'`) or Filters (`'filters'`) sheet
 */
export default function MapPhonePeekLayers({ layers, tide, setOpenMapMenu }) {
  const { heatOffered, windowUnscored, isAuroraMode, isAstroMode, legendPicks, stoodPoints } = layers;
  const picksShown = Boolean(legendPicks) && !isAuroraMode;
  const groundShown = heatOffered && !isAstroMode && !isAuroraMode
    && (!windowUnscored || stoodPoints.length > 0);
  return (
    <div data-testid="wf-map-peek-layers" className="wf-map-peek-pane">
      <LayersTriggers
        filterActiveCount={layers.filterActiveCount}
        onOpenRegions={() => setOpenMapMenu('jump')}
        onOpenFilters={() => setOpenMapMenu('filters')}
      />
      <LayersTide locked={tide.locked} mode={tide.mode} onModePress={tide.onModePress} />
      <LayersHeatKey
        heatOffered={heatOffered}
        unscoredLineShown={layers.unscoredLineShown}
        unscoredLineText={layers.unscoredLineText}
        windowUnscored={windowUnscored}
        colourKey={layers.colourKey}
      />
      {layers.words && <MarkKey eventType={layers.eventType} />}
      {layers.bigSeasShown && <LayersBigSeas />}
      {picksShown && <LayersPicks legendPicks={legendPicks} />}
      {groundShown && (
        <LayersGround heatOffered={heatOffered} windowUnscored={windowUnscored} standDownCount={stoodPoints.length} />
      )}
    </div>
  );
}

MapPhonePeekLayers.propTypes = {
  layers: PropTypes.shape({
    filterActiveCount: PropTypes.number.isRequired,
    heatOffered: PropTypes.bool.isRequired,
    unscoredLineShown: PropTypes.bool.isRequired,
    unscoredLineText: PropTypes.string,
    windowUnscored: PropTypes.bool.isRequired,
    colourKey: COLOUR_KEY_PROP_TYPE.isRequired,
    bigSeasShown: PropTypes.bool.isRequired,
    // `heatOffered && shaped && …` upstream, so a `false` is as possible as a null.
    legendPicks: PropTypes.oneOfType([
      PropTypes.shape({ allowed: PropTypes.number, total: PropTypes.number }),
      PropTypes.bool,
    ]),
    isAuroraMode: PropTypes.bool.isRequired,
    isAstroMode: PropTypes.bool.isRequired,
    words: PropTypes.bool,
    eventType: PropTypes.string,
    stoodPoints: PropTypes.arrayOf(PropTypes.any).isRequired,
  }).isRequired,
  tide: PropTypes.shape(TIDE_ROW_PROP_TYPES).isRequired,
  setOpenMapMenu: PropTypes.func.isRequired,
};
