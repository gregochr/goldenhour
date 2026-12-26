import PropTypes from 'prop-types';
import KvList from '../data/KvList.jsx';
import { sectionLabelClass } from '../users/userFormClasses.js';
import { BUTTON_CLASS, formatInstant } from './warningsAdminShared.js';

const FAILURE_WORDS = {
  NOT_CONFIGURED: 'Not configured (no API key, so the Met Office is not called)',
  UNAUTHORISED: 'Unauthorised (the key was refused)',
  RATE_LIMITED: 'Rate limited by the Met Office',
  UNREACHABLE: 'Feed unreachable',
  MALFORMED_FEED: 'Feed could not be read',
};

/**
 * The ingest's effective state, in words: switched off (the kill switch), on but with no API key (dormant: nothing is
 * polled and no reader sees anything), or on and polling. The server's `active` is trusted when present.
 */
function ingestState(status) {
  if (!status.enabled) return 'Switched off';
  const active = status.active ?? status.apiKeyConfigured;
  return active ? 'On and polling' : 'On but no API key (dormant)';
}

/** A failure reason in words; an unlisted one (HTTP_500) is shown as it was recorded. */
function failureWords(reason) {
  if (!reason) return null;
  return FAILURE_WORDS[reason] ?? reason;
}

/**
 * The ingest as it stands: its state, what the last poll found, what is stored, and a Refresh.
 */
export default function IngestSection({ status, onRefresh }) {
  const attempt = status.lastAttempt;
  return (
    <section aria-labelledby="warnings-admin-ingest" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 id="warnings-admin-ingest" className={sectionLabelClass}>Ingest</h3>
        <button type="button" className={BUTTON_CLASS} onClick={onRefresh} data-testid="warnings-admin-refresh">
          Refresh
        </button>
      </div>
      <KvList
        testId="warnings-admin-ingest-list"
        items={[
          { label: 'State', value: ingestState(status), testId: 'warnings-admin-state' },
          { label: 'Feature flag', value: status.enabled ? 'On' : 'Off', testId: 'warnings-admin-enabled' },
          { label: 'API key', value: status.apiKeyConfigured ? 'Set' : 'Not set' },
          { label: 'Feed URL', value: status.feedUrlConfigured ? 'Set' : 'Not set' },
          { label: 'Last checked', value: formatInstant(attempt?.at), testId: 'warnings-admin-last-checked' },
          { label: 'Last success', value: formatInstant(status.lastSuccessAt), testId: 'warnings-admin-last-success' },
          { label: 'Freshness', value: status.stale ? 'Stale' : 'Fresh', testId: 'warnings-admin-stale' },
          {
            label: 'Failure reason',
            value: attempt && !attempt.succeeded ? failureWords(attempt.failureReason) : null,
            testId: 'warnings-admin-failure',
          },
          { label: 'Feed entries', value: attempt?.feedEntries, mono: true },
          { label: 'Stored last poll', value: attempt?.stored, mono: true },
          { label: 'Already held', value: attempt?.alreadyStored, mono: true },
          { label: 'Gone (404/410)', value: attempt?.goneSkipped, mono: true, testId: 'warnings-admin-gone' },
          { label: 'Malformed', value: attempt?.malformedSkipped, mono: true, testId: 'warnings-admin-malformed' },
          { label: 'Stored versions', value: status.storedVersions, mono: true, testId: 'warnings-admin-stored' },
          { label: 'Simulated versions', value: status.simulatedVersions, mono: true },
        ]}
      />
      <p className="text-xs text-ink-3">
        The poll record resets when the app restarts. Stored warnings are never blanked by a failed poll.
      </p>
    </section>
  );
}

IngestSection.propTypes = {
  status: PropTypes.shape({
    enabled: PropTypes.bool,
    active: PropTypes.bool,
    apiKeyConfigured: PropTypes.bool,
    feedUrlConfigured: PropTypes.bool,
    lastAttempt: PropTypes.shape({
      at: PropTypes.string,
      succeeded: PropTypes.bool,
      failureReason: PropTypes.string,
      feedEntries: PropTypes.number,
      stored: PropTypes.number,
      alreadyStored: PropTypes.number,
      goneSkipped: PropTypes.number,
      malformedSkipped: PropTypes.number,
    }),
    lastSuccessAt: PropTypes.string,
    stale: PropTypes.bool,
    storedVersions: PropTypes.number,
    simulatedVersions: PropTypes.number,
  }).isRequired,
  onRefresh: PropTypes.func.isRequired,
};
