import PropTypes from 'prop-types';

/** "Saving…" while a save is out: a polite status that stays mounted, so a screen reader hears it arrive. */
export default function SavingStatus({ jobKey, saving }) {
  return (
    <span role="status" className="text-xs text-ink-2" data-testid={`saving-${jobKey}`}>
      {saving ? 'Saving…' : ''}
    </span>
  );
}

SavingStatus.propTypes = { jobKey: PropTypes.string.isRequired, saving: PropTypes.bool.isRequired };
