import { useSyncExternalStore } from 'react';
import PropTypes from 'prop-types';
import PinnedNotices from './PinnedNotices.jsx';
import { clearPlaceNotice, placeNotices, subscribePlaceNotices } from '../../utils/placeWrites.js';

/**
 * The late refusals of Locations and Regions, said at the head of whichever of the two is showing.
 *
 * @param {object} props
 * @param {boolean} [props.underBackBar] a panel is open, which on a phone pins a back bar to the top
 */
export default function PlaceNotices({ underBackBar = false }) {
  const notices = useSyncExternalStore(subscribePlaceNotices, placeNotices);
  return (
    <PinnedNotices
      notices={notices.map((notice) => ({ ...notice, onDismiss: () => clearPlaceNotice(notice.key) }))}
      testId="place-notice"
      underBackBar={underBackBar}
    />
  );
}

PlaceNotices.propTypes = {
  underBackBar: PropTypes.bool,
};
