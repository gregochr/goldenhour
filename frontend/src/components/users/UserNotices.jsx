import { useEffect, useState, useSyncExternalStore } from 'react';
import PropTypes from 'prop-types';
import PinnedNotices from '../shared/PinnedNotices.jsx';
import { dropUserRefusal, subscribeUserRefusals, userRefusals } from '../../utils/userRefusals.js';

/** The refusals that have been on screen once: still shown, and not announced again. */
const heard = new WeakSet();

/** Refusals that answered after the screen that sent them had gone, each announced once and kept until dismissed. */
export default function UserNotices({ underBackBar = false }) {
  const refusals = useSyncExternalStore(subscribeUserRefusals, userRefusals);
  const [before] = useState(() => new Set(userRefusals().filter((one) => heard.has(one))));
  useEffect(() => {
    refusals.forEach((one) => heard.add(one));
  }, [refusals]);
  return (
    <PinnedNotices
      notices={refusals.map((one) => ({
        key: one.key,
        about: one.about,
        message: one.message,
        quiet: before.has(one),
        onDismiss: () => dropUserRefusal(one.key),
      }))}
      testId="users-notice"
      underBackBar={underBackBar}
    />
  );
}

UserNotices.propTypes = {
  underBackBar: PropTypes.bool,
};
