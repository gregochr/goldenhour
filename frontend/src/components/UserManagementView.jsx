import DataSplitLayout from './data/DataSplitLayout.jsx';
import SubRegionToast from './subregions/SubRegionToast.jsx';
import { RefusalToastContext } from './users/usersScreenContext.js';
import UsersScreen from './users/UsersScreen.jsx';
import UserListPane from './users/UserListPane.jsx';
import LiteLimitButton from './users/LiteLimitButton.jsx';
import UserReaderPanel from './users/UserReaderPanel.jsx';
import UserAddPanel from './users/UserAddPanel.jsx';
import TempPasswordModal from './users/TempPasswordModal.jsx';
import EditReaderButton from './users/EditReaderButton.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
import useUsersToast from '../hooks/useUsersToast.js';
import useUsersList from '../hooks/useUsersList.js';
import useUserPanel from '../hooks/useUserPanel.js';
import useTempPasswords from '../hooks/useTempPasswords.js';
import useSubRegionVersion from '../hooks/useSubRegionVersion.js';
import { panelNaming } from '../utils/userAdmin.js';

/**
 * Operations → People → Users (sub-regions plan S4b; the Claude Design handoff, Part B), on the shared Data
 * list-and-panel shell (data-tabs-redesign-plan.md, phase P2).
 *
 * <p>One list (search, chip filters, sortable columns, rows without buttons) and, beside it, the reader panel
 * a row opens: Account, Sub-regions, Preferences and legal, Account actions, with Change picks, Edit account and
 * Add user taking over the panel body. The selection is mirrored in the hash ({@code #manage/users/{id}}), so a
 * reload or the Back button lands on the same reader. The panel sits beside the list from 1000px, over it (under a
 * scrim) from 640 to 999px, and on a phone is a full page with a "‹ Users" back bar that also carries Edit. Esc steps
 * back from Change picks or Edit to the reader, then closes the panel; an open dialog keeps the key.
 */
export default function UserManagementView() {
  const { users, loading, loadError, refreshUsers, retry } = useUsersList();
  const { current: tempPassword, show: showTempPassword, dismiss: dismissTempPassword } = useTempPasswords();
  const { message: toast, say, addRefusal, clear: clearToast } = useUsersToast();
  const { policyVersion, rereadSubRegions, handlePolicySaved } = useSubRegionVersion(refreshUsers);
  const isMobile = useIsMobile();
  const {
    selectedUser, panelOpen, adding, mode, setMode, panelRef,
    closePanel, selectUser, startAdd, handleCreated, handleSaveDone, handleDeleted, panelTitle,
  } = useUserPanel({ users, loading, loadError, refreshUsers, onToast: say, onStaleSave: rereadSubRegions });

  let panel = null;
  if (adding) {
    panel = <UserAddPanel onClose={closePanel} onCreated={handleCreated} onToast={say} />;
  } else if (selectedUser) {
    panel = (
      <UserReaderPanel
        key={selectedUser.id}
        user={selectedUser}
        mode={mode}
        onModeChange={setMode}
        onSaveDone={handleSaveDone}
        onClose={closePanel}
        onUsersChanged={refreshUsers}
        onTempPassword={showTempPassword}
        onToast={say}
        onDeleted={handleDeleted}
        policyVersion={policyVersion}
        hideEdit={isMobile}
      />
    );
  }

  // On the phone page the reader's Edit rides the back bar; the other modes have their own Cancel and Save.
  const backAction = isMobile && selectedUser && !adding && mode === 'view'
    ? <EditReaderButton userId={selectedUser.id} onClick={() => setMode('edit')} />
    : null;

  const { panelLabel, backLabel, inSubMode, selectionKey, focusKey } = panelNaming({ adding, selectedUser, mode });

  return (
    <UsersScreen loading={loading} loadError={loadError} onRetry={retry}>
      <RefusalToastContext.Provider value={addRefusal}>
        {!loading && !loadError && (
          <DataSplitLayout
            list={(
              <UserListPane
                users={users}
                selectedId={selectedUser ? selectedUser.id : null}
                panelOpen={panelOpen}
                onSelect={selectUser}
                onAdd={startAdd}
                onSelectionFiltered={closePanel}
                headerActions={<LiteLimitButton onSaved={handlePolicySaved} />}
              />
            )}
            panel={panel}
            onClose={closePanel}
            panelLabel={panelLabel}
            backLabel={backLabel}
            onBack={inSubMode ? () => setMode('view') : closePanel}
            backAction={backAction}
            panelRef={panelRef}
            selectionKey={selectionKey}
            focusKey={focusKey}
            rowTestIdPrefix="users"
            testId="user"
          />
        )}

        {/* Keyed, so that the next password waiting is a new window and a repeated key press cannot dismiss it. */}
        {tempPassword && (
          <TempPasswordModal
            key={`${tempPassword.username} ${tempPassword.password}`}
            tempPassword={tempPassword}
            onClose={dismissTempPassword}
            restoreFocusFallback={panelTitle}
          />
        )}
        <SubRegionToast message={toast} onDone={clearToast} />
      </RefusalToastContext.Provider>
    </UsersScreen>
  );
}
