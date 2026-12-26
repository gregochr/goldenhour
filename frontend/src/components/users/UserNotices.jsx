import { useSyncExternalStore } from 'react';
import ErrorBanner from '../shared/ErrorBanner.jsx';
import { subscribeUserRefusals, userRefusals } from '../../utils/userRefusals.js';

/** Refusals that answered after the screen that sent them had gone, announced as they appear. */
export default function UserNotices() {
  const refusals = useSyncExternalStore(subscribeUserRefusals, userRefusals);
  if (refusals.length === 0) return null;
  return (
    <div role="alert" className="flex flex-col gap-2 p-4 pb-0">
      {refusals.map(({ key, message }) => (
        <ErrorBanner key={key} message={message} data-testid="users-notice" />
      ))}
    </div>
  );
}
