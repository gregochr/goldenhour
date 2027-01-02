import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import InterestsFields from '../interests/InterestsFields.jsx';

/**
 * Settings' "What do you shoot?" (night-nav-plan.md, B1). Each press saves at once; the page holds the line of saves
 * and the pair shown ({@code useReaderSettings}), so a choice survives this dialog closing under it, and a failed
 * save puts the last confirmed pair back. Only the newest press reports here.
 *
 * @param {object} props
 * @param {{nightSkyEvents: boolean, darkSkyNights: boolean}} props.interests the pair shown
 * @param {function} props.onChoose saves a pair; resolves with how its turn ended
 */
export default function InterestsSection({ interests, onChoose }) {
  const [status, setStatus] = useState(null);
  const pressRef = useRef(0);

  async function choose(next) {
    pressRef.current += 1;
    const press = pressRef.current;
    setStatus('saving');
    const outcome = await onChoose(next);
    if (press === pressRef.current) setStatus(outcome);
  }

  return (
    <section data-testid="settings-interests-section">
      <InterestsFields
        value={interests}
        onChange={choose}
        legendClass="text-xs font-semibold text-ink-3 mb-1"
        testIdPrefix="settings"
      />
      <span className="tabular-nums text-xs text-ink-3" aria-live="polite" data-testid="settings-interests-status">
        {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : ''}
      </span>
      {status === 'failed' && (
        <p role="alert" className="text-xs text-danger" data-testid="settings-interests-error">
          Could not save what you shoot. Try again.
        </p>
      )}
    </section>
  );
}

InterestsSection.propTypes = {
  interests: PropTypes.shape({
    nightSkyEvents: PropTypes.bool.isRequired,
    darkSkyNights: PropTypes.bool.isRequired,
  }).isRequired,
  onChoose: PropTypes.func.isRequired,
};
