import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Field, FieldError, heldFieldClass, miniButtonClass } from './LocationFormParts.jsx';
import { fetchDrivePointPlaces } from '../../api/driveTimesAdminApi.js';
import { inputClass } from '../users/userFormClasses.js';
import { coordsValid } from '../../utils/locationEdit.js';
import { COORDS_ERROR, MAX_SPOT_NAME, NO_PASTE, parseCoords } from '../../utils/parkingSpots.js';

/** What the admin is told when a save was refused for want of a road route: the field is then required. */
export const DRIVE_POINT_REQUIRED_HINT = 'No road route reaches this place. Choose the nearest village or car park.';

const OPTIONAL_HINT = 'The nearest village or car park, if no road reaches the pin. Drive times are measured to it.';

/**
 * The lookup of a place near the pin: the typed query, the results and status, and the pick and clear that hand the
 * choice to the form. Only the latest lookup (and none after a pick or clear) writes anything. While {@code held} (a
 * save is out) nothing is looked up, picked or cleared.
 */
function useDrivePointLookup({ lat, lon, onChange, held }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  // Identifies the latest lookup: a reply for an older one (or after a pick or clear) is dropped.
  const token = useRef(0);
  /** Keeps what is typed, unless held (`readOnly` stops a browser; this stops the rest). */
  const type = (text) => { if (!held) setQuery(text); };
  const canLookUp = query.trim() !== '' && coordsValid(lat, lon);

  async function lookUp() {
    if (held || busy) return;
    const mine = ++token.current;
    setBusy(true);
    setStatus('');
    setResults(null);
    try {
      const places = await fetchDrivePointPlaces(query.trim(), Number.parseFloat(lat), Number.parseFloat(lon));
      if (mine !== token.current) return;
      setResults(places);
      setStatus(places.length === 0 ? 'No matching place within 25 km' : '');
    } catch (err) {
      if (mine !== token.current) return;
      setStatus(err?.response?.data?.error ?? 'Could not look up places; try again shortly.');
    } finally {
      if (mine === token.current) setBusy(false);
    }
  }

  function pick(place) {
    if (held) return;
    token.current += 1;
    onChange({ name: place.name, lat: place.lat, lon: place.lon });
    setResults(null);
    setStatus('');
    setQuery('');
    setBusy(false);
  }

  /** Takes a point typed as coordinates, for a car park no village or postcode names. */
  function paste(point) {
    pick(point);
  }

  function clear() {
    if (held) return;
    token.current += 1;
    onChange(null);
    setResults(null);
    setStatus('');
    setBusy(false);
  }

  return { query, setQuery: type, results, status, busy, canLookUp, lookUp, pick, paste, clear };
}

/**
 * Picking a result or pressing Clear removes the button pressed, which drops focus to the page: put it on Clear (after
 * a pick) or the query box (after a clear), unless the reader has put it somewhere else.
 *
 * @param {?object} value the drive point held
 * @param {string} testIdPrefix the field's test id prefix
 * @returns {{root: {current: HTMLElement|null}, choose: (action: () => void) => void}} a ref for the field and a
 *   wrapper for a pick or a clear
 */
function useFocusAfterChoice(value, testIdPrefix) {
  const root = useRef(null);
  const chosen = useRef(false);
  useEffect(() => {
    if (!chosen.current) return;
    chosen.current = false;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const next = value ? 'clear' : 'query';
    root.current?.querySelector(`[data-testid="${testIdPrefix}-${next}"]`)?.focus();
  }, [value, testIdPrefix]);
  const choose = (action) => {
    chosen.current = true;
    action();
  };
  return { root, choose };
}

/** The places a lookup found, each a button that picks it. */
function DrivePointResults({ results, onPick, testIdPrefix, held }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" data-testid={`${testIdPrefix}-results`}>
      {results.map((place, i) => (
        <li key={`${place.name}-${place.lat}-${place.lon}`}>
          <button
            type="button"
            className={miniButtonClass}
            onClick={() => onPick(place)}
            aria-disabled={held || undefined}
            data-testid={`${testIdPrefix}-result-${i}`}
          >
            {place.name}
            {place.detail ? `, ${place.detail}` : ''} · {place.distanceKm.toFixed(1)} km
          </button>
        </li>
      ))}
    </ul>
  );
}

DrivePointResults.propTypes = {
  results: PropTypes.arrayOf(PropTypes.shape({
    name: PropTypes.string, detail: PropTypes.string, lat: PropTypes.number, lon: PropTypes.number,
    distanceKm: PropTypes.number,
  })).isRequired,
  onPick: PropTypes.func.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
  held: PropTypes.bool.isRequired,
};

/** The drive point the form holds, with its Clear button, or "None". */
function DrivePointValue({ value, onClear, testIdPrefix, held }) {
  if (!value) return <span className="text-ink-3" data-testid={`${testIdPrefix}-none`}>None</span>;
  return (
    <>
      <span className="text-ctl text-ink" data-testid={`${testIdPrefix}-name`}>{value.name}</span>
      <span className="tabular-nums text-xs text-ink-2">
        {Number(value.lat).toFixed(4)}, {Number(value.lon).toFixed(4)}
      </span>
      <button type="button" className={miniButtonClass} onClick={onClear} aria-disabled={held || undefined} data-testid={`${testIdPrefix}-clear`}>
        Clear
      </button>
    </>
  );
}

DrivePointValue.propTypes = {
  value: PropTypes.shape({ name: PropTypes.string, lat: PropTypes.number, lon: PropTypes.number }),
  onClear: PropTypes.func.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
  held: PropTypes.bool.isRequired,
};

/** The query box and its Look up button; read-only and `aria-disabled` while held. */
function DrivePointQuery({ query, onQuery, onLookUp, canLookUp, busy, required, testIdPrefix, held }) {
  return (
    <div className="mt-2 flex gap-2">
      <label htmlFor={`${testIdPrefix}-query`} className="sr-only">Village name or postcode</label>
      <input
        id={`${testIdPrefix}-query`}
        type="text"
        autoComplete="off"
        className={heldFieldClass(inputClass, held)}
        readOnly={held}
        placeholder="Village name or postcode"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (canLookUp) void onLookUp();
          }
        }}
        aria-invalid={required || undefined}
        data-testid={`${testIdPrefix}-query`}
      />
      <button
        type="button"
        className={`${miniButtonClass} shrink-0`}
        onClick={onLookUp}
        disabled={!canLookUp}
        aria-disabled={held || busy || undefined}
        data-testid={`${testIdPrefix}-lookup`}
      >
        {busy ? 'Looking up…' : 'Look up'}
      </button>
    </div>
  );
}

DrivePointQuery.propTypes = {
  query: PropTypes.string.isRequired,
  onQuery: PropTypes.func.isRequired,
  onLookUp: PropTypes.func.isRequired,
  canLookUp: PropTypes.bool.isRequired,
  busy: PropTypes.bool.isRequired,
  required: PropTypes.bool.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
  held: PropTypes.bool.isRequired,
};

/** A name and pasted coordinates, "55.1234, -1.5678", for an exact car park the lookup cannot find. */
function DrivePointPaste({ value, onChange, onUse, invalid, describedBy, testIdPrefix, held }) {
  const { name, coords } = value;
  const [wrong, setWrong] = useState('');
  const type = (next) => {
    if (held) return;
    setWrong('');
    onChange({ name, coords, ...next });
  };
  const errorId = `${testIdPrefix}-paste-error-text`;
  const nameWrong = (wrong !== '' && !name.trim()) || invalid;
  const coordsWrong = (wrong !== '' && !parseCoords(coords)) || invalid;
  const describes = (bad) => (bad ? [wrong ? errorId : null, invalid ? describedBy : null].filter(Boolean).join(' ') : undefined);

  function submit() {
    if (held) return;
    const point = parseCoords(coords);
    if (!name.trim() || !point) {
      setWrong(!point ? COORDS_ERROR : 'Give the drive point a name.');
      return;
    }
    onUse({ name: name.trim(), ...point });
    onChange(NO_PASTE);
    setWrong('');
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  };
  return (
    <div className="mt-2">
      <p className="mb-1 text-xs text-ink-3">Or paste coordinates</p>
      <div className="flex gap-2 max-[639px]:flex-col">
        <label htmlFor={`${testIdPrefix}-paste-name`} className="sr-only">Name of the pasted point</label>
        <input
          id={`${testIdPrefix}-paste-name`}
          type="text"
          autoComplete="off"
          maxLength={MAX_SPOT_NAME}
          className={heldFieldClass(inputClass, held)}
          readOnly={held}
          placeholder="Name"
          value={name}
          onChange={(e) => type({ name: e.target.value })}
          aria-invalid={nameWrong || undefined}
          aria-describedby={describes(nameWrong)}
          onKeyDown={onKeyDown}
          data-testid={`${testIdPrefix}-paste-name`}
        />
        <label htmlFor={`${testIdPrefix}-paste-coords`} className="sr-only">Coordinates</label>
        <input
          id={`${testIdPrefix}-paste-coords`}
          type="text"
          autoComplete="off"
          className={heldFieldClass(`${inputClass} tabular-nums`, held)}
          readOnly={held}
          placeholder="55.1234, -1.5678"
          value={coords}
          onChange={(e) => type({ coords: e.target.value })}
          aria-invalid={coordsWrong || undefined}
          aria-describedby={describes(coordsWrong)}
          onKeyDown={onKeyDown}
          data-testid={`${testIdPrefix}-paste-coords`}
        />
        <button
          type="button"
          className={`${miniButtonClass} shrink-0`}
          onClick={submit}
          aria-disabled={held || undefined}
          data-testid={`${testIdPrefix}-paste-use`}
        >
          Use
        </button>
      </div>
      <FieldError message={wrong} testId={`${testIdPrefix}-paste-error`} id={errorId} />
    </div>
  );
}

DrivePointPaste.propTypes = {
  value: PropTypes.shape({ name: PropTypes.string, coords: PropTypes.string }).isRequired,
  onChange: PropTypes.func.isRequired,
  onUse: PropTypes.func.isRequired,
  invalid: PropTypes.bool.isRequired,
  describedBy: PropTypes.string.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
  held: PropTypes.bool.isRequired,
};

/**
 * The drive point of a location (reach-scoped-card-plan R1c): the named place a driver can reach, which drive times
 * are measured to instead of the pin (a summit's, say, is the village below it). Look up a village name or a postcode,
 * pick from the nearest matches, or clear it.
 *
 * <p>Becomes required, with its own sentence, after the server refuses a save (422) because no road route reaches the
 * point. It does not block a save itself: the server is the judge, and the pin it refused may have been fixed instead.
 *
 * @param {object} props
 * @param {?{name: string, lat: number, lon: number}} props.value the drive point held, or null
 * @param {(point: ?{name: string, lat: number, lon: number}) => void} props.onChange picks or clears it
 * @param {string|number} props.lat the location's latitude as typed (the lookup sorts by distance from it)
 * @param {string|number} props.lon the location's longitude as typed
 * @param {boolean} [props.required] whether a refused save has made the field required
 * @param {string} [props.error] the server's sentence for a refusal that belongs to this field
 * @param {string} props.testIdPrefix each control's test id starts with this
 * @param {string} [props.errorTestId] the test id of the error line
 * @param {{name: string, coords: string}} props.paste the "Or paste coordinates" boxes, held by the form
 * @param {(paste: object) => void} props.onPaste types in them
 * @param {boolean} [props.pasteInvalid] a save was stopped because they were never used
 * @param {boolean} [props.held] a save is out: the query is read-only and every button `aria-disabled` and ignored
 */
export default function DrivePointField({
  value, onChange, lat, lon, paste: pasted, onPaste, pasteInvalid = false, required = false, error = '', testIdPrefix,
  errorTestId = undefined, held = false,
}) {
  const {
    query, setQuery, results, status, busy, canLookUp, lookUp, pick, paste, clear,
  } = useDrivePointLookup({ lat, lon, onChange, held });
  const { root, choose } = useFocusAfterChoice(value, testIdPrefix);

  return (
    <Field label={required ? 'Drive point (required)' : 'Drive point'}>
      <div ref={root}>
      <div className="flex flex-wrap items-center gap-2" data-testid={testIdPrefix} data-required={required || undefined}>
        <DrivePointValue value={value} onClear={() => choose(clear)} testIdPrefix={testIdPrefix} held={held} />
      </div>
      <DrivePointQuery
        query={query}
        onQuery={setQuery}
        onLookUp={lookUp}
        canLookUp={canLookUp}
        busy={busy}
        required={required}
        testIdPrefix={testIdPrefix}
        held={held}
      />
      {status && (
        <p className="mt-1.5 text-xs text-ink-2" data-testid={`${testIdPrefix}-status`}>{status}</p>
      )}
      {results && results.length > 0 && (
        <DrivePointResults results={results} onPick={(place) => choose(() => pick(place))} testIdPrefix={testIdPrefix} held={held} />
      )}
      <DrivePointPaste
        value={pasted}
        onChange={onPaste}
        onUse={(point) => choose(() => paste(point))}
        invalid={pasteInvalid}
        describedBy={`${testIdPrefix}-message`}
        testIdPrefix={testIdPrefix}
        held={held}
      />
      <p
        className={`mt-1.5 text-xs ${required ? 'text-danger' : 'text-ink-3'}`}
        data-testid={`${testIdPrefix}-help`}
      >
        {required ? DRIVE_POINT_REQUIRED_HINT : OPTIONAL_HINT}
      </p>
      <FieldError message={error} testId={errorTestId ?? `${testIdPrefix}-error`} id={`${testIdPrefix}-message`} />
      </div>
    </Field>
  );
}

DrivePointField.propTypes = {
  paste: PropTypes.shape({ name: PropTypes.string, coords: PropTypes.string }).isRequired,
  onPaste: PropTypes.func.isRequired,
  pasteInvalid: PropTypes.bool,
  value: PropTypes.shape({ name: PropTypes.string, lat: PropTypes.number, lon: PropTypes.number }),
  onChange: PropTypes.func.isRequired,
  lat: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  lon: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  required: PropTypes.bool,
  error: PropTypes.string,
  testIdPrefix: PropTypes.string.isRequired,
  errorTestId: PropTypes.string,
  held: PropTypes.bool,
};
