import React from 'react';
import PropTypes from 'prop-types';
import TopicIcon from './TopicIcon.jsx';
import { topicNamesOf } from '../../utils/mapLabelLayout.js';

/**
 * What a selected hot topic puts on the map (map-topics-back-plan.md T2): one round badge per topic, the topic's own
 * ink line symbol on the surface, in no colour at all (warmth keeps meaning "worth going"). Replaces the ring layer.
 *
 * <p>Two sizes: 18px INSIDE a placed label (a location chip, an Ask pick chip, a big-seas chip), where the badges are
 * decorative ({@code aria-hidden}, the chip's own name carries the topics) and pressing one is pressing the chip; and
 * 22px ALONE ({@link TopicBadgesAlone}), a real button, for a marked place with no placed label. A place under several
 * topics shows all their badges side by side, in selection order. <b>No marker clustering, at any scale</b> (CLAUDE.md):
 * badges nudge, they never merge.
 *
 * @param {object} props
 * @param {Array<{type: string, name: string}>} props.marks the topics marking the place, in selection order
 * @param {'chip'|'alone'} [props.size] 18px inside a label, or 22px alone
 */
export default function MapTopicSymbols({ marks, size = 'chip' }) {
  return (
    <>
      {marks.map((mark) => (
        <span key={mark.type} className="wf-topic-badge" data-size={size} data-topic={mark.type}>
          <TopicIcon type={mark.icon ?? mark.type} className="wf-topic-badge-icon" />
        </span>
      ))}
    </>
  );
}

MapTopicSymbols.propTypes = {
  marks: PropTypes.arrayOf(PropTypes.shape({
    type: PropTypes.string.isRequired,
    name: PropTypes.string,
    icon: PropTypes.string,
  })).isRequired,
  size: PropTypes.oneOf(['chip', 'alone']),
};

/**
 * The badges inside a placed label, as the leading decorative span: it sits inside the label's own element, so the
 * placer's {@code offsetWidth} measures it. Nothing for an unmarked place.
 *
 * @param {object} props
 * @param {?Array<{type: string, name: string}>} props.marks the place's marks
 * @param {string} [props.omit] a topic type not drawn here (the big-seas chip's own bolt is its BIG_SEAS mark)
 */
export function TopicBadges({ marks = null, omit = undefined }) {
  const shown = (marks ?? []).filter((mark) => mark.type !== omit);
  if (shown.length === 0) return null;
  return (
    <span className="wf-topic-badges" aria-hidden="true" data-testid="map-topic-badges">
      <MapTopicSymbols marks={shown} size="chip" />
    </span>
  );
}

TopicBadges.propTypes = {
  marks: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string.isRequired })),
  omit: PropTypes.string,
};

/**
 * A marked place's badges ALONE: a button the size of its badges at the place's point, for a marked place the
 * placement pass could not give a label. Its press selects the place exactly as the place's chip press does. Never
 * {@code .wf-maplab-chip}, so the topic dim does not touch it; it carries the chips' own fade, warning and selection
 * attributes instead.
 *
 * @param {object} props
 * @param {Array<{type: string, name: string}>} props.marks the place's marks
 * @param {string} props.placeName the place's name
 * @param {string} props.ariaLabel the accessible name, "<place>, <topic names>"
 * @param {object} props.style the placed box's {@code left/top}
 * @param {Function} props.onPress called with the press event
 * @param {Function} [props.refCallback] receives the button node, to hand focus on
 * @param {'fade'} [props.dataAsk] the Ask fade, while an answer's picks are on the map
 * @param {'in'|'out'} [props.dataWarn] the warning lens
 * @param {'true'} [props.dataSelected] the selected place
 */
export function TopicBadgesAlone({
  marks, placeName, ariaLabel, style, onPress, refCallback = undefined, dataAsk = undefined, dataWarn = undefined,
  dataSelected = undefined,
}) {
  return (
    <button
      ref={refCallback}
      type="button"
      className="wf-topic-alone"
      data-testid="map-topic-alone"
      data-place={placeName}
      data-ask={dataAsk}
      data-warn={dataWarn}
      data-selected={dataSelected}
      style={style}
      aria-label={ariaLabel}
      title={`${placeName}, ${topicNamesOf(marks)}`}
      onClick={onPress}
    >
      <MapTopicSymbols marks={marks} size="alone" />
    </button>
  );
}

TopicBadgesAlone.propTypes = {
  marks: PropTypes.arrayOf(PropTypes.shape({
    type: PropTypes.string.isRequired,
    name: PropTypes.string,
  })).isRequired,
  placeName: PropTypes.string.isRequired,
  ariaLabel: PropTypes.string.isRequired,
  style: PropTypes.shape({}).isRequired,
  onPress: PropTypes.func.isRequired,
  refCallback: PropTypes.func,
  dataAsk: PropTypes.oneOf(['fade']),
  dataWarn: PropTypes.oneOf(['in', 'out']),
  dataSelected: PropTypes.oneOf(['true']),
};
