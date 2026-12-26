import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { getSubRegionPolicy, saveSubRegionPolicy } from '../api/subRegionPolicyApi.js';
import { apiErrorMessage } from '../utils/apiError.js';
import ErrorBanner from './shared/ErrorBanner.jsx';
import useLateRefusal from '../hooks/useLateRefusal.js';
import { noAnswer } from '../utils/placeSentences.js';
import { unansweredAct } from '../utils/userAdmin.js';

/**
 * Parses the number box: a whole number from 1 to `max`, or null when it is not one.
 *
 * @param {string} text the box's text
 * @param {number} max the largest limit that can be saved
 * @returns {number|null}
 */
function parseLimit(text, max) {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text);
  return value >= 1 && value <= max ? value : null;
}

/**
 * The saved policy, the number box, the readers-affected check for what is typed, and saving it. A slow answer for an
 * earlier keystroke is dropped, so the count always belongs to the value on screen.
 *
 * @param {object} options
 * @param {(saved: object) => void} [options.onSaved] called with the saved policy after a successful save only
 */
function useSubRegionPolicy({ onSaved }) {
  const [policy, setPolicy] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [draft, setDraft] = useState('');
  // The readers-affected check for the current draft: { state: 'ready' | 'checking' | 'failed', count }.
  const [preview, setPreview] = useState({ state: 'ready', count: 0 });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedNote, setSavedNote] = useState('');
  // Counts the changes to the box and the saves; a check answers only if nothing has happened since it was sent.
  const latestCheck = useRef(0);
  // A save refused after the dialog has closed is left for the Users screen's notices.
  const begin = useLateRefusal();

  useEffect(() => {
    let cancelled = false;
    getSubRegionPolicy()
      .then((loaded) => {
        if (cancelled) return;
        setPolicy(loaded);
        setDraft(String(loaded.liteLimit));
        setPreview({ state: 'ready', count: loaded.liteUsersOverLimit });
      })
      .catch((err) => {
        if (!cancelled) setLoadError(apiErrorMessage(err, 'Could not load the sub-region limit.'));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Policy is null until the first read lands; nothing below is reachable from the screen until then.
  const candidate = policy ? parseLimit(draft, policy.maxLimit) : null;
  const changed = candidate !== null && candidate !== policy.liteLimit;

  function handleChange(event) {
    const text = event.target.value;
    setDraft(text);
    setSavedNote('');
    setSaveError('');
    latestCheck.current += 1;
    const check = latestCheck.current;
    const next = parseLimit(text, policy.maxLimit);
    if (next === null || next === policy.liteLimit) {
      setPreview({ state: 'ready', count: next === null ? 0 : policy.liteUsersOverLimit });
      return;
    }
    setPreview({ state: 'checking', count: 0 });
    getSubRegionPolicy(next)
      .then((answer) => {
        // A slower answer for an earlier keystroke must not overwrite the count for the current one.
        if (latestCheck.current === check) setPreview({ state: 'ready', count: answer.liteUsersOverLimit });
      })
      .catch(() => {
        if (latestCheck.current === check) setPreview({ state: 'failed', count: 0 });
      });
  }

  async function handleSave() {
    if (!changed) return;
    setSaving(true);
    setSaveError('');
    setSavedNote('');
    const refused = begin('limit');
    try {
      const saved = await saveSubRegionPolicy(candidate);
      setPolicy(saved);
      setDraft(String(saved.liteLimit));
      latestCheck.current += 1;
      setPreview({ state: 'ready', count: saved.liteUsersOverLimit });
      setSavedNote(`Saved: Lite readers may now pick up to ${saved.liteLimit}.`);
      if (onSaved) onSaved(saved);
    } catch (err) {
      const message = apiErrorMessage(err, 'Could not save the sub-region limit.');
      const toast = noAnswer(err) ? unansweredAct('save the Lite limit')
        : `Couldn't save the Lite limit: ${apiErrorMessage(err, 'try again.')}`;
      refused(setSaveError, message, toast, 'the Lite limit');
    } finally {
      setSaving(false);
    }
  }

  return {
    policy, loadError, draft, preview, saving, saveError, savedNote, candidate, changed, handleChange, handleSave,
  };
}

/** What the card says about the typed value: invalid, being checked, uncheckable, or over how many readers. */
function LimitMessages({ candidate, preview, maxLimit }) {
  const overLimit = preview.count;
  return (
    <>
      {candidate === null && (
        <p className="text-xs text-danger" role="alert">
          Enter a whole number from 1 to {maxLimit}.
        </p>
      )}
      {candidate !== null && preview.state === 'checking' && (
        <p className="text-xs text-ink-3" role="status" data-testid="sub-region-policy-checking">
          Checking…
        </p>
      )}
      {candidate !== null && preview.state === 'failed' && (
        <p className="text-xs text-danger" role="alert" data-testid="sub-region-policy-check-failed">
          Couldn&apos;t check how many readers are affected.
        </p>
      )}
      {candidate !== null && preview.state === 'ready' && overLimit > 0 && (
        <p className="text-xs text-caution" role="status" data-testid="sub-region-policy-warning">
          {overLimit} Lite {overLimit === 1 ? 'reader holds' : 'readers hold'} more than {candidate}{' '}
          {candidate === 1 ? 'pick' : 'picks'}. They keep them until they next change.
        </p>
      )}
    </>
  );
}

LimitMessages.propTypes = {
  candidate: PropTypes.number,
  preview: PropTypes.shape({ state: PropTypes.string.isRequired, count: PropTypes.number.isRequired }).isRequired,
  maxLimit: PropTypes.number.isRequired,
};

/**
 * The admin setting for how many sub-regions a Lite reader may pick (sub-regions-plan D5, S2).
 * Shows the saved value, says how many Lite readers hold more picks than a lowered value BEFORE it is saved
 * (they keep them until they next change), and saves. Admin only: it lives in the Lite limit dialog on
 * Operations → People → Users, which only the Manage screen (admin) mounts.
 *
 * @param {object} props
 * @param {(saved: object) => void} [props.onSaved] called with the saved policy after a successful save only
 * @param {boolean} [props.bare] drop the card chrome and the title, for a host (the dialog) that supplies both
 */
export default function SubRegionPolicyCard({ onSaved, bare = false }) {
  const {
    policy, loadError, draft, preview, saving, saveError, savedNote, candidate, changed, handleChange, handleSave,
  } = useSubRegionPolicy({ onSaved });

  if (loadError) {
    return <ErrorBanner message={loadError} data-testid="sub-region-policy-error" />;
  }
  if (!policy) {
    return <p className="text-sm text-ink-3 animate-pulse">Loading sub-region limit...</p>;
  }

  return (
    <div className={`${bare ? '' : 'card '}flex flex-col gap-3`} data-testid="sub-region-policy">
      {!bare && <p className="text-sm font-semibold text-ink">Lite sub-region picks</p>}
      <p className="text-xs text-ink-2">
        How many sub-regions a Lite reader may choose. Pro and Admin readers see every sub-region and never choose.
      </p>
      <p className="text-sm text-ink" data-testid="sub-region-policy-current">
        Current limit: {policy.liteLimit}
      </p>
      <div className="flex items-end gap-3">
        <div className="w-32">
          <label htmlFor="sub-region-limit" className="block text-xs text-ink-2 mb-1">
            Picks per Lite reader
          </label>
          <input
            id="sub-region-limit"
            type="number"
            min={1}
            max={policy.maxLimit}
            value={draft}
            onChange={handleChange}
            disabled={saving}
            className="w-full bg-chip border border-edge rounded px-3 py-1.5 text-sm text-ink focus:outline-hidden focus:ring-1 focus:ring-focus max-[639px]:min-h-11"
          />
        </div>
        <button
          type="button"
          className="btn-primary text-sm disabled:opacity-50 disabled:cursor-not-allowed max-[639px]:min-h-11"
          onClick={handleSave}
          disabled={!changed || saving || preview.state !== 'ready'}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>
      <LimitMessages candidate={candidate} preview={preview} maxLimit={policy.maxLimit} />
      {savedNote && (
        <p className="text-xs text-ok" role="status" data-testid="sub-region-policy-saved">
          {savedNote}
        </p>
      )}
      {saveError && (
        <div role="alert">
          <ErrorBanner message={saveError} data-testid="sub-region-policy-save-error" />
        </div>
      )}
    </div>
  );
}

SubRegionPolicyCard.propTypes = {
  onSaved: PropTypes.func,
  bare: PropTypes.bool,
};
