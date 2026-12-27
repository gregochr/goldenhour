import PropTypes from 'prop-types';
import PanelSection from '../data/PanelSection.jsx';
import ErrorBanner from '../shared/ErrorBanner.jsx';
import { busyClasses } from './userFormClasses.js';

/** An account action: what it does, one line on why, and its button. */
function ActionRow({ title, hint, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className="text-sm text-ink">{title}</p>
        <p className="text-xs text-ink-2">{hint}</p>
      </div>
      {children}
    </div>
  );
}

ActionRow.propTypes = { title: PropTypes.string.isRequired, hint: PropTypes.string.isRequired, children: PropTypes.node };

/**
 * The reader panel's Account actions section: the last refusal, then Reset, Disable or Enable (not while awaiting
 * verification) and Delete.
 */
export default function ReaderAccountActions({ user, awaiting, actions }) {
  return (
    <PanelSection label="Account actions">
      {actions.actionError && (
        <div role="alert">
          <ErrorBanner message={actions.actionError} className="mb-2" data-testid="panel-action-error" />
        </div>
      )}
      {!awaiting && (
        <ActionRow title="Reset password" hint="Emails a temporary password. They set a new one at sign-in.">
          <button
            type="button"
            className={`btn-secondary text-xs shrink-0 max-[639px]:min-h-11 ${busyClasses}`}
            onClick={actions.resetPassword}
            aria-disabled={actions.busy.has('reset') || undefined}
            data-testid={`reset-password-${user.id}`}
          >
            {actions.busy.has('reset') ? 'Resetting…' : 'Reset'}
          </button>
        </ActionRow>
      )}
      {!awaiting && (user.enabled ? (
        <ActionRow title="Disable account" hint="They can't sign in until it's enabled again.">
          <button
            type="button"
            className={`btn-secondary text-xs shrink-0 max-[639px]:min-h-11 ${busyClasses}`}
            onClick={actions.disable}
            aria-disabled={actions.busy.has('disable') || undefined}
            data-testid={`disable-user-${user.id}`}
          >
            {actions.busy.has('disable') ? 'Disabling…' : 'Disable'}
          </button>
        </ActionRow>
      ) : (
        <ActionRow title="Enable account" hint="They can sign in again.">
          <button
            type="button"
            className={`btn-secondary text-xs shrink-0 max-[639px]:min-h-11 ${busyClasses}`}
            onClick={actions.enable}
            aria-disabled={actions.busy.has('enable') || undefined}
            data-testid={`enable-user-${user.id}`}
          >
            {actions.busy.has('enable') ? 'Enabling…' : 'Enable'}
          </button>
        </ActionRow>
      ))}
      <ActionRow title="Delete account" hint="Permanent. They get an email saying so.">
        <button
          type="button"
          className="shrink-0 rounded-lg border border-danger px-3 py-1.5 max-[639px]:min-h-11 text-xs font-medium text-danger transition-colors hover:bg-danger/10 focus-visible:outline-2 focus-visible:outline-focus aria-disabled:opacity-50 aria-disabled:cursor-default"
          onClick={actions.deleteAccount}
          aria-disabled={actions.busy.has('delete') || undefined}
          data-testid={`delete-user-${user.id}`}
        >
          {actions.busy.has('delete') ? 'Deleting…' : 'Delete'}
        </button>
      </ActionRow>
    </PanelSection>
  );
}

ReaderAccountActions.propTypes = {
  user: PropTypes.object.isRequired,
  awaiting: PropTypes.bool.isRequired,
  actions: PropTypes.shape({
    actionError: PropTypes.string.isRequired,
    busy: PropTypes.instanceOf(Set).isRequired,
    resetPassword: PropTypes.func.isRequired,
    disable: PropTypes.func.isRequired,
    enable: PropTypes.func.isRequired,
    deleteAccount: PropTypes.func.isRequired,
  }).isRequired,
};
