import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { useCaptureFocus, useCaptureSave, usePostcodeLookup } from '../../hooks/usePostcodeCapture.js';
import AuthHeading from './AuthHeading.jsx';
import ProTag from './ProTag.jsx';

/** Shown under the actions when the save itself fails; the confirmation row stays for a retry. */
const SAVE_FAILED = "Couldn't save. Try again.";

const CHANGE_CLASS = 'text-xs text-ink-2 hover:text-ink shrink-0 py-1.5 '
  + 'aria-disabled:opacity-40 aria-disabled:cursor-default';

const LOCATE_CLASS = 'text-xs text-on underline underline-offset-2 hover:decoration-2 '
  + 'disabled:opacity-40 py-1.5 -my-1.5';

/**
 * The postcode field with its Look up button, or the confirmation row with Change. ONE component holding both:
 * the two shapes are {@code div > [x, button]}, so React keeps the button node from Look up to Change and back.
 * Two components would replace it.
 */
function PostcodeRow({ tid, result, lookup, writing, inputRef, onChange }) {
  const { postcode, setPostcode, lookingUp, lookupError, error, lookUp } = lookup;
  return result ? (
    <div
      className="field flex items-center justify-between gap-3"
      role="group"
      aria-labelledby={tid('label')}
      data-testid={tid('found')}
    >
      <div>
        <div className="flex items-baseline gap-2 text-sm text-ink">
          <span className="text-ok" aria-hidden="true">✓</span>
          <span data-testid={tid('place')}>{result.placeName}</span>
        </div>
        <div
          className="tabular-nums text-meta text-ink-3 mt-0.5"
          data-testid={tid('found-postcode')}
        >
          {result.postcode}
        </div>
      </div>
      <button
        type="button"
        className={CHANGE_CLASS}
        onClick={onChange}
        aria-disabled={writing || undefined}
        data-testid={tid('change')}
      >
        Change
      </button>
    </div>
  ) : (
    <div className="flex gap-2">
      <input
        ref={inputRef}
        id={tid('input')}
        type="text"
        data-testid={tid('input')}
        className={`field flex-1 min-w-0 ${lookupError ? 'field-error' : ''}`}
        placeholder="Enter UK postcode"
        value={postcode}
        onChange={(e) => setPostcode(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') void lookUp(); }}
        autoComplete="postal-code"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        inputMode="text"
        enterKeyHint="search"
        aria-invalid={lookupError ? 'true' : undefined}
        aria-describedby={error ? tid('error') : undefined}
        disabled={writing}
      />
      <button
        type="button"
        className="btn-secondary shrink-0"
        onClick={lookUp}
        disabled={!postcode.trim() || lookingUp || writing}
        data-testid={tid('lookup')}
      >
        {lookingUp ? 'Looking up…' : 'Look up'}
      </button>
    </div>
  );
}

PostcodeRow.propTypes = {
  tid: PropTypes.func.isRequired,
  result: PropTypes.shape({ placeName: PropTypes.string, postcode: PropTypes.string }),
  lookup: PropTypes.shape({
    postcode: PropTypes.string.isRequired,
    setPostcode: PropTypes.func.isRequired,
    lookingUp: PropTypes.bool.isRequired,
    lookupError: PropTypes.string,
    error: PropTypes.string,
    lookUp: PropTypes.func.isRequired,
  }).isRequired,
  writing: PropTypes.bool.isRequired,
  inputRef: PropTypes.shape({ current: PropTypes.object }).isRequired,
  onChange: PropTypes.func.isRequired,
};

/**
 * Under the field while nothing is found yet: the error line (the typed lookup's or the location's; the field's
 * {@code aria-describedby} points at it), then the "Use my location" link.
 */
function LocateArea({ tid, lookup, writing }) {
  const { error, available, locate, locating, lookingUp } = lookup;
  return (
    <>
      {error && (
        <p className="text-xs text-danger mt-1" role="alert" id={tid('error')} data-testid={tid('error')}>
          {error}
        </p>
      )}
      {available && (
        <div className="mt-1">
          <button
            type="button"
            className={LOCATE_CLASS}
            onClick={locate}
            disabled={locating || lookingUp || writing}
            data-testid={tid('use-location')}
          >
            {locating ? 'Locating…' : 'Use my location'}
          </button>
        </div>
      )}
    </>
  );
}

LocateArea.propTypes = {
  tid: PropTypes.func.isRequired,
  lookup: PropTypes.shape({
    error: PropTypes.string,
    available: PropTypes.bool.isRequired,
    locate: PropTypes.func.isRequired,
    locating: PropTypes.bool.isRequired,
    lookingUp: PropTypes.bool.isRequired,
  }).isRequired,
  writing: PropTypes.bool.isRequired,
};

/** Save and the secondary action, with the failed-save line between them. */
function CaptureActions({ tid, hasResult, canSave, primaryRef, primaryLabel, secondaryLabel, writes }) {
  return (
    <div className="flex flex-col gap-2.5">
      <button
        ref={primaryRef}
        type="button"
        className="btn-primary w-full"
        onClick={writes.save}
        disabled={!canSave || writes.writing}
        aria-describedby={hasResult ? tid('found') : undefined}
        data-testid={tid('primary')}
      >
        {primaryLabel}
      </button>
      {writes.saveError && (
        <p className="text-xs text-danger text-center" role="alert" data-testid={tid('save-error')}>
          {typeof writes.saveError === 'string' ? writes.saveError : SAVE_FAILED}
        </p>
      )}
      <button
        type="button"
        className="text-xs text-ink-2 hover:text-ink text-center py-1.5 -my-1.5"
        onClick={writes.skip}
        disabled={writes.writing}
        data-testid={tid('secondary')}
      >
        {secondaryLabel}
      </button>
    </div>
  );
}

CaptureActions.propTypes = {
  tid: PropTypes.func.isRequired,
  hasResult: PropTypes.bool.isRequired,
  canSave: PropTypes.bool.isRequired,
  primaryRef: PropTypes.shape({ current: PropTypes.object }).isRequired,
  primaryLabel: PropTypes.string.isRequired,
  secondaryLabel: PropTypes.string.isRequired,
  writes: PropTypes.shape({
    writing: PropTypes.bool.isRequired,
    saveError: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]).isRequired,
    save: PropTypes.func.isRequired,
    skip: PropTypes.func.isRequired,
  }).isRequired,
};

/**
 * The home-postcode capture shared by the registration {@code HOME} step and the sign-in prompt
 * (login-registration plan §2 #6, frames 1–4 of the design bundle): a heading and sub, the postcode
 * field with its Look up button and the "Use my location" link, the confirmation row a lookup
 * produces, the Pro line, and the two actions.
 *
 * <p>A consumer with a second question to save with the home passes {@code extra} (drawn above the actions),
 * {@code extraDirty} (Save is then live without a place) and {@code commit}, which saves both
 * ({@code useFirstVisitWrites}).
 *
 * <p><b>Without {@code commit} the consumer never saves.</b> Save calls {@code saveHome(postcode, lat, lon, null)} in
 * {@code useCaptureSave} (the null radius keeps the column NULL, as {@code UserSettingsModal} does) and then
 * tells the consumer through {@code onSaved(response)}, a notification. The response is the server's settings
 * answer with the looked-up place name put back on it ({@code PUT /home} does not geocode, so its
 * own {@code homePlaceName} is null), which is what lets the masthead name the place at once. A
 * failed save keeps the confirmation row and says so.
 *
 * <p>{@code onSkip} is the secondary button ("Skip for now" / "Not now"); it may return a promise,
 * and the actions and Change are held while it runs so a second press cannot send a second dismissal.
 *
 * <p>Autofocus is on the postcode field only when {@code autoFocus} is set AND the primary pointer
 * is fine: on a phone it would pop the keyboard up over the card before the reader has read it.
 * The field also takes focus when Change restores it, and a lookup that removes the button the
 * reader pressed moves focus to the primary action rather than to {@code <body>}.
 *
 * <p>Input style: {@code .field} alone, plus the layout utilities {@code flex-1 min-w-0} that let it
 * share a row with the Look up button; the error state adds {@code field-error}.
 */
export default function PostcodeCapture({
  heading,
  sub,
  primaryLabel,
  secondaryLabel,
  onSaved,
  onSkip,
  autoFocus = false,
  testIdPrefix = 'postcode',
  extra = null,
  extraDirty = false,
  commit,
}) {
  const [result, setResult] = useState(null);
  const writes = useCaptureSave({
    result, onSaved, onSkip, commit, canSaveWithout: extraDirty,
  });
  const { writing, saveError, clearSaveError } = writes;
  const { inputRef, primaryRef, refocusFieldRef } = useCaptureFocus({ autoFocus, result, saveError });
  const lookup = usePostcodeLookup({ setResult, inputRef, writing });

  const tid = (name) => `${testIdPrefix}-${name}`;

  // Skipping leaves the form, though it stays drawn until the skip settles: the location request ends now.
  const actions = {
    ...writes,
    skip: () => {
      lookup.dropLocation();
      return writes.skip();
    },
  };

  // Held, not `disabled`, while a write is out: the reader keeps focus on it.
  function handleChange() {
    if (writing) return;
    refocusFieldRef.current = true;
    setResult(null);
    clearSaveError();
  }

  return (
    <div className="flex flex-col gap-4" data-testid={tid('capture')}>
      <div>
        <AuthHeading id={tid('heading')}>{heading}</AuthHeading>
        <p className="text-xs text-ink-2 leading-normal mt-1">{sub}</p>
      </div>

      <div>
        <label
          id={tid('label')}
          className="block text-xs text-ink-2 mb-1"
          htmlFor={tid('input')}
        >
          Home postcode
        </label>
        <PostcodeRow
          tid={tid}
          result={result}
          lookup={lookup}
          writing={writing}
          inputRef={inputRef}
          onChange={handleChange}
        />
        {!result && <LocateArea tid={tid} lookup={lookup} writing={writing} />}
      </div>

      <div
        className="flex items-baseline gap-2 text-xs text-ink-2"
        data-testid={tid('pro-line')}
      >
        <ProTag />
        <span>Also gives you drive times from home to every location.</span>
      </div>

      {extra?.(writing)}

      <CaptureActions
        tid={tid}
        hasResult={!!result}
        canSave={!!result || extraDirty}
        primaryRef={primaryRef}
        primaryLabel={primaryLabel}
        secondaryLabel={secondaryLabel}
        writes={actions}
      />
    </div>
  );
}

PostcodeCapture.propTypes = {
  heading: PropTypes.string.isRequired,
  sub: PropTypes.string.isRequired,
  primaryLabel: PropTypes.string.isRequired,
  secondaryLabel: PropTypes.string.isRequired,
  onSaved: PropTypes.func,
  onSkip: PropTypes.func.isRequired,
  autoFocus: PropTypes.bool,
  testIdPrefix: PropTypes.string,
  /** Given whether a write is out; returns what stands above the actions. */
  extra: PropTypes.func,
  extraDirty: PropTypes.bool,
  commit: PropTypes.func,
};
