import { useState } from 'react';
import PropTypes from 'prop-types';
import Notices, { noticeShape } from './Notices.jsx';
import useClearOfNotices from '../../hooks/useClearOfNotices.js';

/**
 * Notices pinned at the head of a page: in sight however far it is scrolled, without taking focus; past a third of
 * the screen they scroll among themselves.
 *
 * @param {object} props
 * @param {object[]} props.notices as {@code Notices} takes them
 * @param {string} props.testId
 * @param {boolean} [props.underBackBar] a panel is open, which on a phone pins a back bar to the top
 */
export default function PinnedNotices({ notices, testId, underBackBar = false }) {
  const top = underBackBar ? 'top-2 max-[639px]:top-[60px]' : 'top-2';
  const [stack, setStack] = useState(null);
  useClearOfNotices(stack, top);
  return (
    <Notices
      ref={setStack}
      notices={notices}
      testId={testId}
      className={`sticky ${top} z-30 m-4 max-h-[33dvh] overflow-y-auto`}
    />
  );
}

PinnedNotices.propTypes = {
  notices: PropTypes.arrayOf(noticeShape).isRequired,
  testId: PropTypes.string.isRequired,
  underBackBar: PropTypes.bool,
};
