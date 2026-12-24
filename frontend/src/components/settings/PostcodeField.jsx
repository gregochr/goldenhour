import PropTypes from 'prop-types';
import { BUSY_BUTTON } from '../../utils/busyButton.js';

/** The postcode field and its Look up button. */
export default function PostcodeField({
  inputRef, value, setValue, onKeyDown, invalid, described, onLookup, lookingUp,
}) {
  return (
    <div className="flex gap-2">
      <input
        type="text"
        // Named by the section heading above it. Until this, its only name was the
        // placeholder — the name of last resort, an instruction rather than a name, and
        // out of sight whenever the field holds a value, which it does whenever a home
        // is saved. Pointing at the heading keeps the visible words and the name one
        // string by construction (WCAG 2.5.3). Chromium reads it "Home location", the
        // reading the heading itself gets (measured).
        //
        // ⚠️ The placeholder is NOT folded into the name as well. It reaches assistive
        // tech through its own hint property whatever the name is (HTML-AAM maps it as
        // `aria-placeholder`: AXPlaceholderValue, UIA HelpText, `placeholder-text`), so a
        // name carrying "Enter UK postcode" too would say it twice — on the empty field
        // the "set a postcode" nudge and the map's ⌂ both land on.
        aria-labelledby="settings-home-heading"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Enter UK postcode"
        ref={inputRef}
        // `.field` REPLACES the old utility string (index.css records why); only the layout
        // utilities that let it share a row with the button stay beside it.
        className={`field flex-1 min-w-0 ${invalid ? 'field-error' : ''}`}
        autoComplete="postal-code"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        inputMode="text"
        enterKeyHint="search"
        aria-invalid={invalid ? 'true' : undefined}
        aria-describedby={described ? 'settings-lookup-error' : undefined}
        data-testid="settings-postcode-input"
      />
      {/* Truly disabled only while the field is empty — a state the reader cannot reach
          from ON this button. Busy is `aria-disabled` (see BUSY_BUTTON). */}
      <button
        className={`btn-primary text-sm ${BUSY_BUTTON}`}
        onClick={onLookup}
        disabled={!value.trim()}
        aria-disabled={lookingUp || undefined}
        data-testid="settings-lookup-btn"
      >
        {lookingUp ? 'Looking up…' : 'Look up'}
      </button>
    </div>
  );
}

PostcodeField.propTypes = {
  inputRef: PropTypes.object.isRequired,
  value: PropTypes.string.isRequired,
  setValue: PropTypes.func.isRequired,
  onKeyDown: PropTypes.func.isRequired,
  invalid: PropTypes.bool.isRequired,
  described: PropTypes.bool.isRequired,
  onLookup: PropTypes.func.isRequired,
  lookingUp: PropTypes.bool.isRequired,
};
