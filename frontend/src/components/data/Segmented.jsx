import PropTypes from 'prop-types';

/**
 * A single-select button group ("Today · 7 days · 30 days"): joined buttons in one bordered pill, the chosen one
 * lit. Each button carries {@code aria-pressed}; the group is a labelled {@code role="group"}. The caller owns the
 * value. Phone buttons are 44px tall.
 *
 * @param {object} props
 * @param {string} props.label the group's accessible name
 * @param {Array<{value: string, label: string, ariaLabel?: string}>} props.options the buttons, in order; an
 *   {@code ariaLabel} keeps the accessible name long when the visible label is a short form
 * @param {string} props.value the chosen option's value
 * @param {(value: string) => void} props.onChange called with the pressed option's value
 * @param {boolean} [props.disabled] true to make every button inert (a save in flight)
 * @param {boolean} [props.tightOnPhone] less side padding on a phone, for a row of many buttons
 * @param {string} props.testId the group's test id; each button is {@code {testId}-{value lower case}}
 */
export default function Segmented({
  label, options, value, onChange, testId, disabled = false, tightOnPhone = false,
}) {
  return (
    <div
      className="inline-flex shrink-0 self-start overflow-hidden rounded-lg border border-edge"
      role="group"
      aria-label={label}
      data-testid={testId}
    >
      {options.map((option, index) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={`cursor-pointer px-3 py-1.5 tabular-nums text-meta transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:cursor-default disabled:opacity-60 max-[639px]:min-h-11 ${tightOnPhone ? 'max-[639px]:px-2 ' : ''}${
              index > 0 ? 'border-l border-edge' : ''
            } ${on ? 'bg-on text-on-ink focus-visible:outline-on-ink' : 'text-ink-2 hover:text-ink focus-visible:outline-focus'}`}
            aria-label={option.ariaLabel}
            data-testid={`${testId}-${option.value.toLowerCase()}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

Segmented.propTypes = {
  label: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    value: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    ariaLabel: PropTypes.string,
  })).isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  testId: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  tightOnPhone: PropTypes.bool,
};
