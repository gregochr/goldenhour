import { useMapsApp } from '../../hooks/useMapsApp.js';
import { setMapsApp } from '../../utils/mapsApp.js';

/** The two choices, in the order listed. */
const OPTIONS = [
  { value: 'apple', label: 'Apple Maps' },
  { value: 'google', label: 'Google Maps' },
];

/**
 * The Directions section of Settings: which maps app the directions buttons open, saved the moment it is pressed. The
 * device's own choice, like Appearance: no request, no loading state, every role.
 *
 * @returns {JSX.Element} the section
 */
export default function DirectionsSection() {
  const current = useMapsApp();
  return (
    <section data-testid="settings-directions">
      <h3 className="text-xs font-semibold text-ink-3 mb-2">Directions</h3>
      {/* Equal shares of the row. Wraps: at 320px and 200% text the two do not fit a row, and `.wf-seg` clips what overflows. */}
      <div className="wf-seg flex-wrap" role="group" aria-label="Directions" data-testid="settings-directions-choice">
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            data-testid={`settings-directions-choice-${option.value}`}
            aria-pressed={option.value === current}
            onClick={() => setMapsApp(option.value)}
            className={`wf-seg-btn flex-1${option.value === current ? ' on' : ''}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-3 mt-1">Used by the directions buttons on this device.</p>
    </section>
  );
}
