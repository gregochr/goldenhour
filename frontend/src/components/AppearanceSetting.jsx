import { useAppearancePreference } from '../hooks/useTheme.js';
import { setAppearance } from '../utils/appearance.js';

/** The three choices, in the order the plan lists them. */
const OPTIONS = [
  { value: 'system', label: 'Follow system' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

/**
 * The Appearance section of Settings (Fell F4b): Follow system, Dark or Light, applied the moment it is pressed. It is
 * the device's own choice (owner decision D5): it lives in this browser's storage, never in the API or the database,
 * so it has no request, no loading state and nothing to save, which is why Settings draws it outside the settings
 * fetch and it works when that fetch fails.
 *
 * @returns {JSX.Element} the section
 */
export default function AppearanceSetting() {
  const preference = useAppearancePreference();
  return (
    <section className="mb-5" data-testid="settings-appearance">
      <h3 className="text-xs font-semibold text-ink-3 mb-2">Appearance</h3>
      {/* Equal shares of the row, wrapping where the names do not fit one, as Directions below does. */}
      <div className="wf-seg flex-wrap" role="group" aria-label="Appearance" data-testid="settings-appearance-choice">
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            data-testid={`settings-appearance-choice-${option.value}`}
            aria-pressed={option.value === preference}
            onClick={() => setAppearance(option.value)}
            className={`wf-seg-btn flex-1${option.value === preference ? ' on' : ''}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-3 mt-1">Saved on this device only.</p>
    </section>
  );
}
