import React from 'react';
import PropTypes from 'prop-types';
import TopicIcon from './TopicIcon.jsx';

/** "King tide · HW 15:42 · 4.4 m": a name, then its served short line when there is one. */
function lineOf({ name, detail }) {
  return detail ? `${name} · ${detail}` : name;
}

/**
 * The place callout's topic line (map-topics-back-plan.md T2): one line per hot topic marking the place, "King tide
 * · HW 15:42 · 4.4 m" (the topic's name, then the first served short line of its topics, {@code glance.value}, when it has
 * one; never derived on the client), each led by the topic's
 * symbol so a reader can match the badge on the map to its name. Shared by the phone card and the docked panel
 * through {@code MapPlaceBody}. A family mark (Snow, Mist) has the one symbol and one line for each kind that applies
 * at this place. Nothing at all for a place no selected topic marks.
 *
 * @param {object} props
 * @param {Array<{type: string, name: string, detail: ?string}>} [props.marks] the place's marks, in selection order
 */
export default function MapPlaceTopics({ marks = [] }) {
  if (marks.length === 0) return null;
  return (
    <ul className="wf-place-topics" data-testid="map-place-marks">
      {marks.map((mark) => (
        <li key={mark.type} className="wf-place-topic" data-topic={mark.type}>
          <TopicIcon type={mark.icon ?? mark.type} className="wf-place-topic-icon" />
          {mark.kinds ? (
            <span>
              {mark.kinds.map((kind) => <span key={kind.type} className="block">{lineOf(kind)}</span>)}
            </span>
          ) : <span>{lineOf(mark)}</span>}
        </li>
      ))}
    </ul>
  );
}

MapPlaceTopics.propTypes = {
  marks: PropTypes.arrayOf(PropTypes.shape({
    type: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    detail: PropTypes.string,
    /** A family mark's own icon type, and the kinds of it that apply at this place. */
    icon: PropTypes.string,
    kinds: PropTypes.arrayOf(PropTypes.shape({
      type: PropTypes.string.isRequired, name: PropTypes.string.isRequired, detail: PropTypes.string,
    })),
  })),
};
