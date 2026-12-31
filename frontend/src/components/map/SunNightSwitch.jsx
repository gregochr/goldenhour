import PropTypes from 'prop-types';

const OPTIONS = ['sun', 'night'];

/**
 * The Sun / Night switch (night-nav-plan.md "Navigation"): a radio group of two, the arrow keys moving between
 * them. Plain on purpose: slice B2 finishes it (its place in the window control, the icon and the narrow form).
 */
export default function SunNightSwitch({
  mode, onChange, nightLabel = 'Night', nightName = 'Night',
}) {
  function onKeyDown(event) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const next = mode === 'sun' ? 'night' : 'sun';
    onChange(next);
    event.currentTarget.parentElement?.querySelector(`[data-option="${next}"]`)?.focus();
  }
  return (
    <div className="wf-seg wf-sun-night" role="radiogroup" aria-label="Sun or night" data-testid="sun-night-switch">
      {OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          data-testid="sun-night-option"
          data-option={option}
          aria-checked={mode === option}
          aria-label={option === 'night' ? nightName : undefined}
          tabIndex={mode === option ? 0 : -1}
          className={`wf-seg-btn${mode === option ? ' on' : ''}`}
          onClick={() => onChange(option)}
          onKeyDown={onKeyDown}
        >
          {option === 'sun' ? 'Sun' : nightLabel}
        </button>
      ))}
    </div>
  );
}

SunNightSwitch.propTypes = {
  mode: PropTypes.oneOf(OPTIONS).isRequired,
  onChange: PropTypes.func.isRequired,
  nightLabel: PropTypes.string,
  nightName: PropTypes.string,
};
