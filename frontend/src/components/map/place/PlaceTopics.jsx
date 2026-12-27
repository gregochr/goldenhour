import PropTypes from 'prop-types';
import TopicIcon from '../TopicIcon.jsx';
import MapPlaceTopics from '../MapPlaceTopics.jsx';
import { mergeTopics } from '../../../utils/placeCard.js';

/**
 * This window's hot topics with their icons, as plain text (they are not pressable and must not look it). A selected
 * topic that marks this place adds its detail to its own entry; a mark no badge names keeps its own line.
 *
 * @param {object} props
 * @param {object[]} props.badges the window's served badges, already filtered for this place
 * @param {object[]} [props.marks] the selected topics marking this place
 */
export default function PlaceTopics({ badges, marks = null }) {
  const { entries, extraMarks } = mergeTopics(badges, marks);
  return (
    <>
      <MapPlaceTopics marks={extraMarks} />
      {entries.length > 0 && (
        <ul className="wf-place-topline" data-testid="map-callout-topics" aria-label="Topics here">
          {entries.map((entry) => (
            <li key={`${entry.type}:${entry.label}`}>
              {entry.type && <TopicIcon type={entry.type} className="wf-place-topic-icon" />}
              <span>{entry.detail ? `${entry.label} · ${entry.detail}` : entry.label}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

PlaceTopics.propTypes = {
  badges: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string, label: PropTypes.string })).isRequired,
  marks: PropTypes.arrayOf(PropTypes.object),
};
