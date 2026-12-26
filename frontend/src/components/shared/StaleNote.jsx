import { useSyncExternalStore } from 'react';
import PropTypes from 'prop-types';
import { placeNotices, subscribePlaceNotices } from '../../utils/placeWrites.js';

/**
 * Under a place's own panel, while the list could not be read again after its save: what is shown may be old. The
 * banner at the head of the page is what announces it, so this is not a second alert.
 *
 * @param {object} props
 * @param {string} props.placeKey the place's write key ({@code location:{id}}, {@code region:{id}})
 */
export default function StaleNote({ placeKey }) {
  const message = useSyncExternalStore(
    subscribePlaceNotices,
    () => placeNotices().find((notice) => notice.key === `stale:${placeKey}`)?.message ?? '',
  );
  if (!message) return null;
  return <p className="px-[18px] pt-3 text-xs text-danger max-[639px]:px-4" data-testid="stale-note">{message}</p>;
}

StaleNote.propTypes = {
  placeKey: PropTypes.string.isRequired,
};
