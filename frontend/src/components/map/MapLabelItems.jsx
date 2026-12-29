import PropTypes from 'prop-types';
import { pickedLineText } from '../../utils/pickGeography.js';
import { regionCountText } from '../../utils/warningLens.js';
import { levelClasses } from '../../utils/warnings.js';
import { stoodPlaceAriaLabel } from '../../utils/standDown.js';
import { VERDICT_WORDS } from '../../utils/verdictWords.js';
import { PlannedMark } from './MapLabelChips.jsx';
import {
  regionLabelModel, stoodLabelText, warnName, warnOf,
} from '../../utils/mapLabelLayout.js';

/**
 * The label layer's text labels (code-quality-plan.md §4.1): the home marker, a reach ring's label, a region
 * name and a stood-down place. Each renders exactly the element `MapLabels` used to render inline, with its
 * ref and inline position handed in; none holds state, and the layer re-renders them whenever it renders.
 */

/**
 * The home marker. Visual only.
 *
 * @param {object} props
 * @param {{current: ?Element}} props.nodeRef the layer's home ref
 * @param {object} props.style the inline position
 * @returns {import('react').ReactElement} the marker
 */
export function HomeLabel({ nodeRef, style }) {
  return (
    <span
      ref={nodeRef}
      className="wf-hm"
      aria-hidden="true"
      data-testid="map-label-home"
      style={style}
    >
      <i className="wf-hm-mk" />
      <span className="wf-hm-lb">Home</span>
    </span>
  );
}

HomeLabel.propTypes = {
  nodeRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  style: PropTypes.shape({}).isRequired,
};

/**
 * A reach ring's label.
 *
 * @param {object} props
 * @param {string} props.text the ring's text
 * @param {Function} props.refCallback files the node under its key
 * @param {object} props.style the inline position
 * @returns {import('react').ReactElement} the label
 */
export function RingLabel({ text, refCallback, style }) {
  return (
    <span
      ref={refCallback}
      className="wf-ringlb"
      aria-hidden="true"
      data-testid="map-label-ring"
      style={style}
    >
      {text}
    </span>
  );
}

RingLabel.propTypes = {
  text: PropTypes.string.isRequired,
  refCallback: PropTypes.func.isRequired,
  style: PropTypes.shape({}).isRequired,
};

/**
 * A region label's lines: the stood-down pair, the shaped body with its picks line, or the bare name.
 *
 * @param {object} props
 * @param {{rid: string, standDown: ?string}} props.item the region item
 * @param {?Map<string, number>} props.regionPicks sub-regions held per region, or null
 * @param {boolean} props.warned whether a warning covers the region
 * @returns {import('react').ReactNode} the lines
 */
function RegionBody({ item, regionPicks, warned }) {
  if (item.standDown) {
    return (
      <>
        <span className="wf-maplab-standdown-name">{item.rid}</span>
        <span className="wf-maplab-standdown-cause">{`${VERDICT_WORDS.STAND_DOWN} · ${item.standDown}`}</span>
      </>
    );
  }
  if (regionPicks) {
    // A shaped body (S5a-2): a third line saying how many of the region's sub-regions the reader holds, or that
    // none are theirs. Plain text in this aria-hidden, click-through pane (no button; the door lives in the
    // region panel). A stood-down label keeps its two lines instead.
    const held = regionPicks.get(item.rid) ?? 0;
    return (
      <>
        <span className="wf-maplab-region-name">{item.rid}</span>
        <span
          className="wf-maplab-region-picks"
          data-testid="map-label-region-picks"
          data-picked={held > 0 ? 'true' : 'false'}
        >
          {pickedLineText(held)}
        </span>
      </>
    );
  }
  return warned ? <span className="wf-maplab-region-name">{item.rid}</span> : item.rid;
}

RegionBody.propTypes = {
  item: PropTypes.shape({ rid: PropTypes.string, standDown: PropTypes.string }).isRequired,
  regionPicks: PropTypes.instanceOf(Map),
  warned: PropTypes.bool.isRequired,
};

/**
 * One line per warning covering the region, most severe first (WG1): visual only, like the whole layer (the
 * spoken sentence lives in the Where row).
 *
 * @param {object} props
 * @param {Array<object>} props.warns the region's warning lines
 * @returns {import('react').ReactElement} the lines
 */
function RegionWarns({ warns }) {
  return (
    <span className="wf-maplab-region-warns" data-testid="map-label-region-warns">
      {warns.map((line) => (
        <span key={line.warningId} className="wf-maplab-region-warn" data-testid="map-label-region-warn">
          <span
            className={`wf-maplab-region-chip ${levelClasses(line.level)}`}
            data-level={line.level}
            data-testid="map-label-region-chip"
          >
            {line.text}
          </span>
          <span className="wf-maplab-region-count" data-testid="map-label-region-count">
            {regionCountText(line, { short: warns.length > 1 })}
          </span>
        </span>
      ))}
    </span>
  );
}

RegionWarns.propTypes = {
  warns: PropTypes.arrayOf(PropTypes.shape({ warningId: PropTypes.any })).isRequired,
};

/**
 * A region name label, with the warnings that cover its places.
 *
 * @param {object} props
 * @param {object} props.item the region item
 * @param {Function} props.refCallback files the node under its key
 * @param {object} props.style the inline position
 * @param {boolean} props.tiny whether the frame is tiny
 * @param {?Map<string, number>} props.regionPicks sub-regions held per region, or null
 * @param {?Array<object>} props.warns the region's warning lines, or null
 * @returns {import('react').ReactElement} the label
 */
export function RegionLabel({
  item, refCallback, style, tiny, regionPicks, warns,
}) {
  const model = regionLabelModel(item, { regionPicks, warns, tiny });
  return (
    <span
      ref={refCallback}
      className={model.className}
      aria-hidden="true"
      data-hot={model.dataHot}
      data-tiny={model.dataTiny}
      data-standdown={model.dataStandDown}
      data-picks={model.dataPicks}
      data-warn={model.dataWarn}
      data-testid="map-label-region"
      style={style}
    >
      <RegionBody item={item} regionPicks={regionPicks} warned={model.warned} />
      {model.warned && <RegionWarns warns={warns} />}
    </span>
  );
}

RegionLabel.propTypes = {
  item: PropTypes.shape({ rid: PropTypes.string }).isRequired,
  refCallback: PropTypes.func.isRequired,
  style: PropTypes.shape({}).isRequired,
  tiny: PropTypes.bool,
  regionPicks: PropTypes.instanceOf(Map),
  warns: PropTypes.arrayOf(PropTypes.shape({})),
};

/**
 * A stood-down place's muted label, a button that selects the place.
 *
 * @param {object} props
 * @param {{name: string, reason: ?string}} props.place the stood place
 * @param {Function} props.refCallback files the node under its key
 * @param {object} props.style the inline position
 * @param {boolean} props.selected whether the place is the selection
 * @param {boolean} props.tiny whether the frame is tiny
 * @param {boolean} props.askActive whether an answer's picks are on the map
 * @param {?Set<string>} props.warnCovered the names inside the picked-out warning, or null
 * @param {Function} props.onPress called when the label is pressed (hides any tooltip, then selects)
 * @returns {import('react').ReactElement} the label
 */
export function StoodLabel({
  place, refCallback, style, selected, tiny, askActive, warnCovered, planned = false, onPress,
}) {
  return (
    <button
      type="button"
      ref={refCallback}
      className="wf-maplab-chip wf-plabel wf-maplab-stood"
      data-mark="poor"
      data-testid="map-label-stood"
      data-selected={selected ? 'true' : undefined}
      data-tiny={tiny ? 'true' : undefined}
      data-ask={askActive ? 'fade' : undefined}
      data-warn={warnOf(warnCovered, place.name)}
      style={style}
      aria-label={warnName(
        planned ? `${stoodPlaceAriaLabel(place.name, place.reason)}, in your plan` : stoodPlaceAriaLabel(place.name, place.reason),
        place.name, warnCovered,
      )}
      onClick={onPress}
    >
      <i className="wf-plabel-mark" aria-hidden="true" />
      <b className="wf-maplab-chip-n">{place.name}</b>
      {' '}
      <span className="wf-maplab-stood-w" aria-hidden="true">
        {stoodLabelText(place, tiny)}
      </span>
      {planned && <PlannedMark />}
    </button>
  );
}

StoodLabel.propTypes = {
  place: PropTypes.shape({ name: PropTypes.string, reason: PropTypes.string }).isRequired,
  refCallback: PropTypes.func.isRequired,
  style: PropTypes.shape({}).isRequired,
  selected: PropTypes.bool,
  tiny: PropTypes.bool,
  askActive: PropTypes.bool,
  warnCovered: PropTypes.instanceOf(Set),
  planned: PropTypes.bool,
  onPress: PropTypes.func.isRequired,
};
