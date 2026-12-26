import PropTypes from 'prop-types';
import UserChangePicks from './UserChangePicks.jsx';
import UserEditAccount from './UserEditAccount.jsx';
import UserReaderView from './UserReaderView.jsx';
import useReaderActions from '../../hooks/useReaderActions.js';
import useReaderSubRegions from '../../hooks/useReaderSubRegions.js';

/**
 * The reader panel (handoff B3): everything the old ▶ row and the Edit screen held, in sections. Account,
 * Sub-regions, Preferences and legal, Account actions; an amber box on top while the account is awaiting
 * verification. Change picks and Edit account swap the body; the confirm dialogs carry the handoff's copy.
 *
 * <p>The sub-region standing is read from {@code GET /api/users/{id}/sub-regions}; nothing is derived here.
 * A Pro or Admin reader shows the line that covers every sub-region, plus the picks kept from Lite when
 * there are any, and no Change or Clear buttons. While {@code enforced} is false a dashed note says the picks
 * are saved but do not limit this reader's ratings yet.
 *
 * @param {object} props
 * @param {object} props.user the user summary
 * @param {'view'|'picks'|'edit'} props.mode which body the panel shows (held by the parent, so Esc can step back)
 * @param {(mode: string) => void} props.onModeChange
 * @param {() => void} props.onClose closes the panel
 * @param {() => Promise<void>} props.onUsersChanged refetches the list
 * @param {(info: {username: string, password: string}) => void} props.onTempPassword shows the temporary
 *   password modal
 * @param {(message: string) => void} props.onToast shows a one-line confirmation
 * @param {() => void} props.onSaveDone told after Edit account or Change picks has saved
 * @param {(id: number) => Promise<void>|void} props.onDeleted told after the account is gone
 * @param {boolean} [props.hideEdit] true on the phone page, where Edit rides the back bar instead of the Account
 *   section (the parent draws it there)
 * @param {number} [props.policyVersion] bumped when the Lite limit is saved: the sub-region state is refetched in
 *   place (no remount, so a Change picks draft survives, and a failed refetch keeps the state already loaded)
 */
export default function UserReaderPanel({
  user, mode, onModeChange, onSaveDone, onClose, onUsersChanged, onTempPassword, onToast, onDeleted,
  policyVersion = 0, hideEdit = false,
}) {
  const { sub, setSub, loadSub } = useReaderSubRegions(user.id, user.role, policyVersion);
  const actions = useReaderActions({ user, loadSub, onUsersChanged, onTempPassword, onToast, onDeleted });
  const setMode = onModeChange;

  if (mode === 'picks' && sub.state) {
    return (
      <UserChangePicks
        user={user}
        state={sub.state}
        onClose={onClose}
        onCancel={() => setMode('view')}
        onToast={onToast}
        onSaved={async (next, toast) => {
          setSub({ loading: false, state: next, error: false });
          onSaveDone();
          await onUsersChanged();
          onToast(toast);
        }}
      />
    );
  }

  if (mode === 'edit') {
    return (
      <UserEditAccount
        user={user}
        pickCount={sub.state ? sub.state.picks.length : null}
        limit={sub.state?.limit ?? 0}
        onClose={onClose}
        onCancel={() => setMode('view')}
        onPartial={onUsersChanged}
        onToast={onToast}
        onSaved={async (message) => {
          onSaveDone();
          await onUsersChanged();
          if (message) onToast(message);
        }}
      />
    );
  }

  return (
    <>
      <UserReaderView
        user={user}
        sub={sub}
        actions={actions}
        hideEdit={hideEdit}
        onModeChange={setMode}
        onClose={onClose}
      />
      {actions.dialogElement}
    </>
  );
}

UserReaderPanel.propTypes = {
  user: PropTypes.object.isRequired,
  mode: PropTypes.oneOf(['view', 'picks', 'edit']).isRequired,
  onModeChange: PropTypes.func.isRequired,
  onSaveDone: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onUsersChanged: PropTypes.func.isRequired,
  onTempPassword: PropTypes.func.isRequired,
  onToast: PropTypes.func.isRequired,
  onDeleted: PropTypes.func.isRequired,
  policyVersion: PropTypes.number,
  hideEdit: PropTypes.bool,
};
