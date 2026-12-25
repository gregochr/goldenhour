import { useCallback, useState } from 'react';
import ErrorBanner from './shared/ErrorBanner.jsx';
import DataSplitLayout from './data/DataSplitLayout.jsx';
import SubRegionToast from './subregions/SubRegionToast.jsx';
import UserListPane from './users/UserListPane.jsx';
import LiteLimitButton from './users/LiteLimitButton.jsx';
import UserReaderPanel from './users/UserReaderPanel.jsx';
import UserAddPanel from './users/UserAddPanel.jsx';
import TempPasswordModal from './users/TempPasswordModal.jsx';
import EditReaderButton from './users/EditReaderButton.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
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
  const { users, loading, loadError, refreshUsers } = useUsersList();
  const { current: tempPassword, show: showTempPassword, dismiss: dismissTempPassword } = useTempPasswords();
  const [toast, setToast] = useState(null);
  const clearToast = useCallback(() => setToast(null), []);
  const { policyVersion, rereadSubRegions, handlePolicySaved } = useSubRegionVersion(refreshUsers);
  const isMobile = useIsMobile();
  const {
    selectedUser, panelOpen, adding, mode, setMode, panelRef,
    closePanel, selectUser, startAdd, handleCreated, handleSaveDone, handleDeleted, panelTitle,
  } = useUserPanel({ users, loading, loadError, refreshUsers, onToast: setToast, onStaleSave: rereadSubRegions });

  let panel = null;
  if (adding) {
    panel = <UserAddPanel onClose={closePanel} onCreated={handleCreated} onToast={setToast} />;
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
        onToast={setToast}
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
    <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="user-management">
      {loading && <p className="p-4 text-sm text-ink-3 animate-pulse">Loading users...</p>}
      <ErrorBanner message={loadError} className="m-4" data-testid="users-load-error" />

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
    </div>
  );
}
