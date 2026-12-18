import React from 'react';
import PropTypes from 'prop-types';
import TopicIcon from './TopicIcon.jsx';

/**
 * The place callout's topic line (map-topics-back-plan.md T2): one line per hot topic marking the place, "Fresh snow
 * · 66 coastal" (the topic's name, then the chip's own {@code where} when it has one), each led by the topic's
 * symbol so a reader can match the badge on the map to its name. Shared by the phone card and the docked panel
 * through {@code MapPlaceBody}. Nothing at all for a place no selected topic marks.
 *
 * @param {object} props
 * @param {Array<{type: string, name: string, where: ?string}>} [props.marks] the place's marks, in selection order
 */
export default function MapPlaceTopics({ marks = [] }) {
  if (marks.length === 0) return null;
  return (
    <ul className="wf-place-topics" data-testid="map-place-marks">
      {marks.map((mark) => (
        <li key={mark.type} className="wf-place-topic" data-topic={mark.type}>
          <TopicIcon type={mark.type} className="wf-place-topic-icon" />
          <span>{mark.where ? `${mark.name} · ${mark.where}` : mark.name}</span>
        </li>
      ))}
    </ul>
  );
}

MapPlaceTopics.propTypes = {
  marks: PropTypes.arrayOf(PropTypes.shape({
    type: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    where: PropTypes.string,
  })),
};
