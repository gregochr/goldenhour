import { useState } from 'react';
import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import ErrorBanner from '../shared/ErrorBanner.jsx';
import SubRegionPicker from '../subregions/SubRegionPicker.jsx';
import useConfirmDialog from '../../hooks/useConfirmDialog.js';
import { saveUserSubRegions } from '../../api/userApi.js';
import { apiErrorMessage } from '../../utils/apiError.js';
import useLateRefusal from '../../hooks/useLateRefusal.js';
import { noAnswer } from '../../utils/placeSentences.js';
import { unansweredAct } from '../../utils/userAdmin.js';

/**
 * Change picks (handoff B4): the panel body becomes the shared {@code SubRegionPicker} in edit mode at the
 * reader's limit. The admin's save goes through {@code PUT /api/users/{id}/sub-regions}, which skips the change
 * rule and clears the reader's lock, so the footer says so. Clear all picks confirms first, then PUTs an
 * empty list.
 *
 * @param {object} props
 * @param {{id: number, username: string}} props.user the reader
 * @param {import('../../api/subRegionApi.js').SubRegionState} props.state the admin GET (options, picks, limit)
 * @param {() => void} props.onClose closes the whole panel
 * @param {() => void} props.onCancel back to the reader view
 * @param {(state: object, toast: string) => void} props.onSaved told the new state and the toast to show
 * @param {(message: string) => void} props.onToast says a refusal that lands after the picker has gone
 */
export default function UserChangePicks({ user, state, onClose, onCancel, onSaved, onToast }) {
  // Only what was changed here is held, against picks that can be read again: a pick another save has just stored
  // stays chosen, and past the limit the admin decides which to drop.
  const [draft, setDraft] = useState({ added: [], removed: [] });
  const held = state.picks.map((pick) => pick.areaId);
  const value = [
    ...held.filter((id) => !draft.removed.includes(id)),
    ...draft.added.filter((id) => !held.includes(id)),
  ];
  const choose = (next) => setDraft({
    added: next.filter((id) => !held.includes(id)),
    removed: held.filter((id) => !next.includes(id)),
  });
  const begin = useLateRefusal(onToast);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { openDialog, closeDialog, dialogElement } = useConfirmDialog();

  async function persist(areaIds, toast) {
    setSaving(true);
    setError('');
    const refused = begin(`picks:${user.id}`);
    try {
      const next = await saveUserSubRegions(user.id, areaIds);
      onSaved(next, toast);
    } catch (err) {
      const fallback = `Couldn't save ${user.username}'s picks. Try again.`;
      const toast = noAnswer(err) ? unansweredAct(`save ${user.username}'s picks`)
        : `Couldn't save ${user.username}: ${apiErrorMessage(err, 'try again.')}`;
      refused(setError, apiErrorMessage(err, fallback), toast, user.username);
    } finally {
      setSaving(false);
    }
  }

  function handleClearAll() {
    openDialog({
      title: `Clear all of ${user.username}'s picks?`,
      message: "They'll see no ratings until they choose again, and will be asked at their next sign-in.",
      confirmLabel: 'Clear picks',
      maxWidth: 'sm',
      onConfirm: () => {
        closeDialog();
        void persist([], `Cleared all of ${user.username}'s picks.`);
      },
    });
  }

  const overLimit = value.length > state.limit;
  const footer = (
    <div className="flex flex-col gap-3 px-[18px] py-4 max-[639px]:px-4">
      <p className="text-xs text-ink-2">
        Saving also clears their lock, so they can change their picks again straight away.
      </p>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          className="rounded-sm px-1 py-0.5 text-sm text-danger hover:text-danger-2 focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40 max-[639px]:min-h-11"
          onClick={handleClearAll}
          disabled={saving || state.picks.length === 0}
          data-testid="clear-all-picks"
        >
          Clear all picks
        </button>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="rounded-sm px-1 py-0.5 text-sm text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus max-[639px]:min-h-11"
            onClick={onCancel}
            disabled={saving}
            data-testid="change-picks-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary max-[639px]:min-h-11"
            onClick={() => persist(value, `Saved ${user.username}'s picks. Their lock is cleared.`)}
            disabled={saving || value.length === 0 || overLimit}
            data-testid="save-picks"
          >
            {saving ? 'Saving…' : 'Save picks'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <PanelShell
        title={`Change ${user.username}'s picks`}
        subtitle={`${value.length} of ${state.limit} chosen`}
        onClose={onClose}
        testIdPrefix="user-panel"
        testId="user-change-picks"
        footer={footer}
      >
        <div className="flex flex-col gap-3 px-[18px] py-4 max-[639px]:px-4">
          {error && (
            <div role="alert">
              <ErrorBanner message={error} data-testid="change-picks-error" />
            </div>
          )}
          <SubRegionPicker
            options={state.options ?? []}
            value={value}
            limit={state.limit}
            onChange={choose}
            showCount={false}
            testIdPrefix="admin-picker"
          />
        </div>
      </PanelShell>
      {dialogElement}
    </>
  );
}

UserChangePicks.propTypes = {
  user: PropTypes.shape({ id: PropTypes.number.isRequired, username: PropTypes.string.isRequired }).isRequired,
  state: PropTypes.shape({
    limit: PropTypes.number.isRequired,
    picks: PropTypes.arrayOf(PropTypes.object).isRequired,
    options: PropTypes.arrayOf(PropTypes.object),
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
  onToast: PropTypes.func.isRequired,
};
