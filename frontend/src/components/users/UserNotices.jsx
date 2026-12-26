import { useEffect, useState, useSyncExternalStore } from 'react';
import Notices from '../shared/Notices.jsx';
import { dropUserRefusal, subscribeUserRefusals, userRefusals } from '../../utils/userRefusals.js';

/** The refusals that have been on screen once: still shown, and not announced again. */
const heard = new WeakSet();

/** Refusals that answered after the screen that sent them had gone, each announced once and kept until dismissed. */
export default function UserNotices() {
  const refusals = useSyncExternalStore(subscribeUserRefusals, userRefusals);
  const [before] = useState(() => new Set(userRefusals().filter((one) => heard.has(one))));
  useEffect(() => {
    refusals.forEach((one) => heard.add(one));
  }, [refusals]);
  return (
    <Notices
      notices={refusals.map((one) => ({
        key: one.key,
        about: one.about,
        message: one.message,
        quiet: before.has(one),
        onDismiss: () => dropUserRefusal(one.key),
      }))}
      testId="users-notice"
      className="m-4 mb-0"
    />
  );
}
