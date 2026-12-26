import { useSyncExternalStore } from 'react';
import Notices from './Notices.jsx';
import { clearPlaceNotice, placeNotices, subscribePlaceNotices } from '../../utils/placeWrites.js';

/** The late refusals of Locations and Regions, said at the head of whichever of the two is showing. */
export default function PlaceNotices() {
  const notices = useSyncExternalStore(subscribePlaceNotices, placeNotices);
  return (
    <Notices
      notices={notices.map((notice) => ({ ...notice, onDismiss: () => clearPlaceNotice(notice.key) }))}
      testId="place-notice"
      className="m-4"
    />
  );
}
