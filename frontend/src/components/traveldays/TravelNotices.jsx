import PropTypes from 'prop-types';
import Notices, { noticeShape } from '../shared/Notices.jsx';

/** Refusals that no panel or draft bar of their own is left to show, announced as they appear. */
export default function TravelNotices({ notices, className = '' }) {
  return <Notices notices={notices} testId="travel-notice" className={className} />;
}

TravelNotices.propTypes = {
  notices: PropTypes.arrayOf(noticeShape).isRequired,
  className: PropTypes.string,
};
