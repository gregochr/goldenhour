import { useState, useSyncExternalStore } from 'react';
import PropTypes from 'prop-types';
import Notices from './Notices.jsx';
import useClearOfNotices from '../../hooks/useClearOfNotices.js';
import { clearPlaceNotice, placeNotices, subscribePlaceNotices } from '../../utils/placeWrites.js';

/**
 * The late refusals of Locations and Regions, said at the head of whichever of the two is showing. They stay in sight
 * however far the page is scrolled, without taking focus; past a third of the screen they scroll among themselves.
 *
 * @param {object} props
 * @param {boolean} [props.underBackBar] a panel is open, which on a phone pins a back bar to the top
 */
export default function PlaceNotices({ underBackBar = false }) {
  const notices = useSyncExternalStore(subscribePlaceNotices, placeNotices);
  const top = underBackBar ? 'top-2 max-[639px]:top-[60px]' : 'top-2';
  const [stack, setStack] = useState(null);
  useClearOfNotices(stack, top);
  return (
    <Notices
      ref={setStack}
      notices={notices.map((notice) => ({ ...notice, onDismiss: () => clearPlaceNotice(notice.key) }))}
      testId="place-notice"
      className={`sticky ${top} z-30 m-4 max-h-[33dvh] overflow-y-auto`}
    />
  );
}

PlaceNotices.propTypes = {
  underBackBar: PropTypes.bool,
};
