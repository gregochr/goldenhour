import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import ReaderAccountActions from './ReaderAccountActions.jsx';
import { AccountSection, PreferencesSection } from './ReaderFacts.jsx';
import ReaderSubRegions from './ReaderSubRegions.jsx';
import {
  STATUS, STATUS_LABELS, formatJoinedPhrase, formatSentWhen, roleLabel, statusOf,
} from '../../utils/userAdmin.js';
import { busyClasses } from './userFormClasses.js';

/** The amber box on top while the account is awaiting verification, with Resend where there is an address. */
function AwaitingBox({ user, busy, onResend }) {
  const sentWhen = formatSentWhen(user.verificationSentAt);
  return (
    <div className="border-b border-line px-[18px] py-4 max-[639px]:px-4" data-testid="awaiting-verification">
      <p className="rounded border border-caution/50 bg-caution/10 px-3 py-2 text-sm text-ink">
        Hasn&apos;t confirmed their email.{sentWhen ? ` The link was sent ${sentWhen}.` : ''}
      </p>
      {user.email && (
        <button
          type="button"
          className={`btn-primary mt-3 text-sm max-[639px]:min-h-11 ${busyClasses}`}
          onClick={onResend}
          aria-disabled={busy.has('resend') || undefined}
          data-testid={`resend-verify-${user.id}`}
        >
          {busy.has('resend') ? 'Sending…' : 'Resend verification email'}
        </button>
      )}
    </div>
  );
}

AwaitingBox.propTypes = { user: PropTypes.object.isRequired, busy: PropTypes.instanceOf(Set).isRequired, onResend: PropTypes.func.isRequired };

/**
 * The reader panel's own body: the awaiting box, Account, Sub-regions, Preferences and legal, and Account actions.
 *
 * @param {object} props
 * @param {object} props.user the user summary
 * @param {{loading: boolean, state: object|null, error: boolean}} props.sub the sub-region read
 * @param {object} props.actions the account actions, from {@code useReaderActions}
 * @param {boolean} props.hideEdit true on the phone page, where Edit rides the back bar
 * @param {(mode: string) => void} props.onModeChange
 * @param {() => void} props.onClose closes the panel
 */
export default function UserReaderView({ user, sub, actions, hideEdit, onModeChange, onClose }) {
  const status = statusOf(user);
  const awaiting = status === STATUS.AWAITING;

  return (
    <PanelShell
      title={user.username}
      subtitle={`${roleLabel(user.role)} · ${STATUS_LABELS[status]} · joined ${formatJoinedPhrase(user.createdAt)}`}
      onClose={onClose}
      testIdPrefix="user-panel"
      testId="user-reader-panel"
    >
      {awaiting && <AwaitingBox user={user} busy={actions.busy} onResend={actions.resend} />}
      <AccountSection user={user} hideEdit={hideEdit} onEdit={() => onModeChange('edit')} />
      <ReaderSubRegions
        user={user}
        sub={sub}
        awaiting={awaiting}
        onChangePicks={() => onModeChange('picks')}
        onClearLock={actions.clearLock}
        clearingLock={actions.busy.has('clearLock')}
      />
      <PreferencesSection user={user} onOptOut={actions.marketingOptOut} optingOut={actions.busy.has('optOut')} />
      <ReaderAccountActions user={user} awaiting={awaiting} actions={actions} />
    </PanelShell>
  );
}

UserReaderView.propTypes = {
  user: PropTypes.object.isRequired,
  sub: PropTypes.object.isRequired,
  actions: PropTypes.object.isRequired,
  hideEdit: PropTypes.bool.isRequired,
  onModeChange: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
