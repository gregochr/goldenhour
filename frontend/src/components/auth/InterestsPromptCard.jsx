import { useState } from 'react';
import PropTypes from 'prop-types';
import AuthHeading from './AuthHeading.jsx';
import InterestsFields from '../interests/InterestsFields.jsx';
import { saveInterests } from '../../api/settingsApi.js';

/** The first-visit prompt when only "What do you shoot?" is still due: its own heading, Save always live. */
export default function InterestsPromptCard({ initialInterests, onSaved, onDone, onNotNow }) {
  const [interests, setInterests] = useState(initialInterests);
  const [writing, setWriting] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save() {
    if (writing) return;
    setWriting(true);
    setFailed(false);
    try {
      // The request first, on its own line: `onSaved?.(await …)` would never send it with no listener.
      const answer = await saveInterests(interests);
      onSaved?.(answer, interests);
      onDone();
    } catch {
      setFailed(true);
      setWriting(false);
    }
  }

  async function skip() {
    if (writing) return;
    setWriting(true);
    await onNotNow();
  }

  return (
    <div className="flex flex-col gap-4" data-testid="prompt-capture">
      <AuthHeading id="prompt-heading">What do you shoot?</AuthHeading>
      <div>
        <InterestsFields
          value={interests}
          onChange={setInterests}
          busy={writing}
          legendClass="sr-only"
          testIdPrefix="prompt"
        />
        <p className="text-xs text-ink-2">You can change this in Settings.</p>
      </div>
      <div className="flex flex-col gap-2.5">
        {/* Held, not `disabled`, while the save is out: the reader keeps focus on it. */}
        <button
          type="button"
          className="btn-primary w-full"
          onClick={save}
          aria-disabled={writing || undefined}
          data-testid="prompt-primary"
        >
          Save
        </button>
        {failed && (
          <p className="text-xs text-danger text-center" role="alert" data-testid="prompt-save-error">
            {"Couldn't save what you shoot. Try again."}
          </p>
        )}
        <button
          type="button"
          className="text-xs text-ink-2 hover:text-ink text-center py-1.5 -my-1.5"
          onClick={skip}
          aria-disabled={writing || undefined}
          data-testid="prompt-secondary"
        >
          Not now
        </button>
      </div>
    </div>
  );
}

InterestsPromptCard.propTypes = {
  initialInterests: PropTypes.shape({
    nightSkyEvents: PropTypes.bool.isRequired,
    darkSkyNights: PropTypes.bool.isRequired,
  }).isRequired,
  onSaved: PropTypes.func,
  onDone: PropTypes.func,
  onNotNow: PropTypes.func.isRequired,
};
