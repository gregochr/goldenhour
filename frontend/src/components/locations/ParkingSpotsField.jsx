import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { Field, FieldError, heldFieldClass, miniButtonClass } from './LocationFormParts.jsx';
import { inputClass } from '../users/userFormClasses.js';
import {
  MAX_PARKING_SPOTS, MAX_SPOT_NAME, MAX_WHEN_TO_USE, emptySpotRow, moveRow, spotErrorField, spotRowError,
} from '../../utils/parkingSpots.js';

const MONO_INPUT = `${inputClass} tabular-nums`;

/** A labelled input of a spot row. */
function RowInput({ id, label, value, onChange, held, mono = false, errorId = undefined, ...rest }) {
  return (
    <Field label={label} htmlFor={id}>
      <input
        id={id}
        type="text"
        autoComplete="off"
        className={heldFieldClass(mono ? MONO_INPUT : inputClass, held)}
        readOnly={held}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={id}
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        {...rest}
      />
    </Field>
  );
}

RowInput.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  held: PropTypes.bool.isRequired,
  mono: PropTypes.bool,
  errorId: PropTypes.string,
};

/** A small row button, `aria-disabled` (never `disabled`, which would drop focus) when it cannot act. */
function RowButton({ label, name, onClick, off = false, held, testId }) {
  return (
    <button
      type="button"
      className={`${miniButtonClass} max-[639px]:min-w-11`}
      onClick={() => { if (!off && !held) onClick(); }}
      aria-disabled={off || held || undefined}
      aria-label={name}
      data-testid={testId}
    >
      {label}
    </button>
  );
}

RowButton.propTypes = {
  label: PropTypes.string.isRequired,
  name: PropTypes.string.isRequired,
  onClick: PropTypes.func.isRequired,
  off: PropTypes.bool,
  held: PropTypes.bool.isRequired,
  testId: PropTypes.string.isRequired,
};

/** One other spot: its four fields, its error, and the buttons that move, promote or remove it. */
function SpotRow({ row, index, count, onChange, onMove, onMakeMain, onRemove, held, error, ids }) {
  const id = (name) => `${ids.prefix}-spot-${index}-${name}`;
  const set = (field) => (value) => onChange(index, { ...row, [field]: value });
  const called = row.name.trim() || `spot ${index + 1}`;
  const errorId = `${id('error')}-text`;
  const wrong = spotErrorField(row, error);
  const describes = (field) => (wrong === field ? errorId : undefined);
  return (
    <li className="rounded-md border border-line p-3" data-testid={`${ids.prefix}-spot-${index}`}>
      <div role="group" aria-label={`Parking spot ${index + 1}`}>
      <div className="grid grid-cols-2 items-end gap-3 max-[639px]:grid-cols-1">
        <RowInput id={id('name')} label="Name" value={row.name} onChange={set('name')} held={held} errorId={describes('name')} maxLength={MAX_SPOT_NAME} />
        <RowInput id={id('coords')} label="Coordinates" value={row.coords} onChange={set('coords')} held={held} errorId={describes('coords')} mono placeholder="55.1234, -1.5678" />
        <RowInput id={id('when')} label="When to use (optional, shown to everyone)" value={row.whenToUse} onChange={set('whenToUse')} held={held} errorId={describes('when')} maxLength={MAX_WHEN_TO_USE} />
        <RowInput id={id('walk')} label="Walk (minutes, optional)" value={row.walk} onChange={set('walk')} held={held} errorId={describes('walk')} mono inputMode="numeric" />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <RowButton label="Up" name={`Move ${called} up`} onClick={() => onMove(index, -1)} off={index === 0} held={held} testId={id('up')} />
        <RowButton label="Down" name={`Move ${called} down`} onClick={() => onMove(index, 1)} off={index === count - 1} held={held} testId={id('down')} />
        <RowButton label="Make this the main spot" name={`Make ${called} the main spot`} onClick={() => onMakeMain(index)} off={spotRowError(row) !== null} held={held} testId={id('main')} />
        <RowButton label="Remove" name={`Remove ${called}`} onClick={() => onRemove(index)} held={held} testId={id('remove')} />
      </div>
      <FieldError message={error} testId={ids.errorTestId} id={errorId} />
      </div>
    </li>
  );
}

SpotRow.propTypes = {
  row: PropTypes.shape({
    key: PropTypes.string, name: PropTypes.string, coords: PropTypes.string, whenToUse: PropTypes.string,
    walk: PropTypes.string,
  }).isRequired,
  index: PropTypes.number.isRequired,
  count: PropTypes.number.isRequired,
  onChange: PropTypes.func.isRequired,
  onMove: PropTypes.func.isRequired,
  onMakeMain: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  held: PropTypes.bool.isRequired,
  error: PropTypes.string.isRequired,
  ids: PropTypes.shape({ prefix: PropTypes.string, errorTestId: PropTypes.string }).isRequired,
};

/**
 * A row just added takes the focus on its Name, where the admin types next.
 *
 * @param {number} count the rows
 * @param {string} prefix the field's test id prefix
 * @returns {() => void} call it as a row is added
 */
function useFocusNewRow(count, prefix) {
  const added = useRef(false);
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    document.getElementById(`${prefix}-spot-${count - 1}-name`)?.focus();
  }, [count, prefix]);
  return () => { added.current = true; };
}

/**
 * Removing a row, or making the last one without a main spot the main one, takes its button away, which drops focus
 * to the page: put it on Add, unless the reader has put it somewhere else.
 */
function useFocusAfterRemoval(count, addRef) {
  const last = useRef(count);
  useEffect(() => {
    const removed = count < last.current;
    last.current = count;
    const active = document.activeElement;
    if (removed && (!active || active === document.body)) addRef.current?.focus();
  }, [count, addRef]);
}

/**
 * The walk from the drive point, and the other places to park (parking-spots-plan): add, edit, remove, reorder and
 * swap one with the main spot. All of it is an edit in the form, saved with everything else.
 *
 * @param {object} props
 * @param {?object} props.drivePoint the drive point held; without one there is no walk to record
 * @param {string} props.walk the walk field's text
 * @param {(text: string) => void} props.onWalk types it
 * @param {Array<object>} props.spots the spot rows
 * @param {(rows: Array<object>) => void} props.onSpots replaces them
 * @param {(index: number) => void} props.onMakeMain swaps a row with the main spot
 * @param {string} props.error the form's current error
 * @param {?string} props.errorField the field it belongs to ({@code walk} or {@code spot:N} here)
 * @param {boolean} props.held a save is out
 * @param {string} props.testIdPrefix each control's test id starts with this
 * @param {string} props.errorTestId the test id of the error line
 */
export default function ParkingSpotsField({
  drivePoint, walk, onWalk, spots, onSpots, onMakeMain, error, errorField, held, testIdPrefix, errorTestId,
}) {
  const addRef = useRef(null);
  useFocusAfterRemoval(spots.length, addRef);
  const focusNewRow = useFocusNewRow(spots.length, testIdPrefix);
  const full = spots.length >= MAX_PARKING_SPOTS;
  const errorFor = (field) => (errorField === field ? error : '');
  const ids = { prefix: testIdPrefix, errorTestId };
  return (
    <>
      <div>
        {drivePoint ? (
          <>
            <RowInput id={`${testIdPrefix}-walk`} label="Walk from here (minutes)" value={walk} onChange={(v) => { if (!held) onWalk(v); }} held={held} mono inputMode="numeric" errorId={errorFor('walk') ? `${testIdPrefix}-walk-message` : undefined} />
            <p className="mt-1.5 text-xs text-ink-3">The walk from the car at the drive point, if there is one.</p>
          </>
        ) : (
          <p className="text-xs text-ink-3" data-testid={`${testIdPrefix}-walk-hint`}>
            To record a walk, set a drive point at the car park.
          </p>
        )}
        <FieldError message={errorFor('walk')} testId={errorTestId} id={`${testIdPrefix}-walk-message`} />
      </div>
      <Field label="Other places to park">
        <p className="mb-2 text-xs text-ink-3" data-testid={`${testIdPrefix}-public-note`}>
          Every reader is shown these names, notes and walks. The access note is admin only.
        </p>
        {spots.length > 0 && (
          <ul className="flex flex-col gap-2" data-testid={`${testIdPrefix}-spots`}>
            {spots.map((row, i) => (
              <SpotRow
                key={row.key}
                row={row}
                index={i}
                count={spots.length}
                onChange={(at, next) => { if (!held) onSpots(spots.map((r, j) => (j === at ? next : r))); }}
                onMove={(at, by) => onSpots(moveRow(spots, at, by))}
                onMakeMain={onMakeMain}
                onRemove={(at) => onSpots(spots.filter((_, j) => j !== at))}
                held={held}
                error={errorFor(`spot:${i}`)}
                ids={ids}
              />
            ))}
          </ul>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            ref={addRef}
            className={miniButtonClass}
            onClick={() => {
              if (full || held) return;
              focusNewRow();
              onSpots([...spots, emptySpotRow()]);
            }}
            aria-disabled={full || held || undefined}
            data-testid={`${testIdPrefix}-spot-add`}
          >
            Add a parking spot
          </button>
          {full && <span className="text-xs text-ink-3">Up to {MAX_PARKING_SPOTS}.</span>}
        </div>
      </Field>
    </>
  );
}

ParkingSpotsField.propTypes = {
  drivePoint: PropTypes.shape({ name: PropTypes.string, lat: PropTypes.number, lon: PropTypes.number }),
  walk: PropTypes.string.isRequired,
  onWalk: PropTypes.func.isRequired,
  spots: PropTypes.arrayOf(PropTypes.object).isRequired,
  onSpots: PropTypes.func.isRequired,
  onMakeMain: PropTypes.func.isRequired,
  error: PropTypes.string.isRequired,
  errorField: PropTypes.string,
  held: PropTypes.bool.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
  errorTestId: PropTypes.string.isRequired,
};
