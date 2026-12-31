import PropTypes from 'prop-types';

/** The two choices the reader makes, in the order listed (docs/design/night-nav/Notes.dc.html). */
const CHOICES = [
  { key: 'nightSkyEvents', title: 'Night-sky events', line: 'Aurora, meteor showers, noctilucent cloud' },
  { key: 'darkSkyNights', title: 'Dark-sky nights', line: 'Milky Way, star trails: any clear, moonless night' },
];

const ROW_CLASS = 'flex items-start gap-2 py-2 text-sm text-ink';
const BOX_CLASS = 'mt-0.5 size-[18px] shrink-0 accent-on';

/** One checkbox with its bold name and the line under it, all one label. */
function Row({ title, line, ...input }) {
  return (
    <label className={`${ROW_CLASS} ${input.disabled ? '' : 'cursor-pointer'}`}>
      <input type="checkbox" className={BOX_CLASS} {...input} />
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        {' '}
        <span className="block text-xs text-ink-2">{line}</span>
      </span>
    </label>
  );
}

Row.propTypes = {
  title: PropTypes.string.isRequired,
  line: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
};

/**
 * "What do you shoot?": sunrise and sunset (always on), then the two night choices. Real checkboxes in a fieldset.
 * The first visit's prompt, registration's home step and Settings all draw this one.
 *
 * <p>A {@code busy} set is held rather than {@code disabled}, so focus is not lost while a save is out.
 *
 * @param {object} props
 * @param {{nightSkyEvents: boolean, darkSkyNights: boolean}} props.value the pair shown
 * @param {function} props.onChange told the new pair
 * @param {string} [props.legendClass] the question's own style; {@code 'sr-only'} where a heading already asks it
 * @param {boolean} [props.busy] whether a save is out
 * @param {string} props.testIdPrefix
 */
export default function InterestsFields({
  value, onChange, legendClass = 'text-sm font-extrabold text-ink mb-1', busy = false, testIdPrefix,
}) {
  return (
    <fieldset className="min-w-0 border-0 p-0 m-0" data-testid={`${testIdPrefix}-interests`}>
      <legend className={legendClass}>What do you shoot?</legend>
      <Row title="Sunrise and sunset" line="Always on" checked disabled readOnly />
      {CHOICES.map(({ key, title, line }) => (
        <Row
          key={key}
          title={title}
          line={line}
          checked={value[key]}
          aria-disabled={busy || undefined}
          onChange={(e) => { if (!busy) onChange({ ...value, [key]: e.target.checked }); }}
          data-testid={`${testIdPrefix}-interest-${key}`}
        />
      ))}
    </fieldset>
  );
}

InterestsFields.propTypes = {
  value: PropTypes.shape({
    nightSkyEvents: PropTypes.bool.isRequired,
    darkSkyNights: PropTypes.bool.isRequired,
  }).isRequired,
  onChange: PropTypes.func.isRequired,
  legendClass: PropTypes.string,
  busy: PropTypes.bool,
  testIdPrefix: PropTypes.string.isRequired,
};
