import PropTypes from 'prop-types';
import { CheckRow, Field, heldFieldClass } from './LocationFormParts.jsx';
import useAdminSeasons from '../../hooks/useAdminSeasons.js';
import { inputClass, sectionLabelClass } from '../users/userFormClasses.js';
import { MAX_KNOWN_FOR, MAX_SEASON_NOTE } from '../../utils/seasonFields.js';

/** One season's tick, and its note about this place while it is ticked. */
function SeasonTick({ season, tick, onTick, onNote, held, testIdPrefix }) {
  const noteId = `${testIdPrefix}-note-${season.code}`;
  return (
    <div>
      <CheckRow
        label={season.enabled === false ? `${season.label} (switched off)` : season.label}
        checked={tick != null}
        onChange={(checked) => { if (!held) onTick(checked); }}
        testId={`${testIdPrefix}-season-${season.code}`}
        held={held}
      />
      {tick && (
        <div className="ml-6 mb-2 phone:ml-0">
          <label htmlFor={noteId} className="mb-1 block text-xs text-ink-2">{`Note for ${season.label} (optional)`}</label>
          <input
            id={noteId}
            type="text"
            autoComplete="off"
            maxLength={MAX_SEASON_NOTE}
            className={heldFieldClass(inputClass, held)}
            readOnly={held}
            value={tick.note}
            onChange={(e) => onNote(e.target.value)}
            data-testid={`${testIdPrefix}-note-${season.code}`}
          />
        </div>
      )}
    </div>
  );
}

SeasonTick.propTypes = {
  season: PropTypes.shape({ code: PropTypes.string, label: PropTypes.string, enabled: PropTypes.bool }).isRequired,
  tick: PropTypes.shape({ note: PropTypes.string }),
  onTick: PropTypes.func.isRequired,
  onNote: PropTypes.func.isRequired,
  held: PropTypes.bool.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
};

/**
 * The season ticks and "Known for" of a location (place-highlights-plan.md S3), shared by the add and edit forms. The
 * list is the admin's own; if it cannot be read the ticks already there are kept, and only what changes is sent.
 *
 * @param {object} props
 * @param {Array<{code: string, note: string}>} props.seasons the ticks
 * @param {string} props.knownFor the words
 * @param {(next: Array<object>) => void} props.onSeasons sets the ticks
 * @param {(next: string) => void} props.onKnownFor sets the words
 * @param {boolean} props.held a save is out
 * @param {string} props.testIdPrefix
 */
export default function SeasonTicksField({ seasons, knownFor, onSeasons, onKnownFor, held, testIdPrefix }) {
  const list = useAdminSeasons();
  const ticks = new Map(seasons.map((tick) => [tick.code, tick]));
  const setTick = (code, on) => {
    onSeasons(on ? [...seasons, { code, note: '' }] : seasons.filter((tick) => tick.code !== code));
  };
  const setNote = (code, note) => {
    onSeasons(seasons.map((tick) => (tick.code === code ? { code, note } : tick)));
  };
  return (
    <div className="flex flex-col gap-4" data-testid={`${testIdPrefix}-seasons`}>
      <fieldset className="m-0 min-w-0 border-0 p-0 [overflow-wrap:anywhere]">
        <legend className={`${sectionLabelClass} mb-1 p-0`}>Seasons here</legend>
        {list.error && (
          <p className="text-xs text-ink-3" data-testid={`${testIdPrefix}-seasons-error`}>
            The seasons could not be loaded. Ticks already saved stay as they are.
          </p>
        )}
        {list.seasons?.length === 0 && (
          <p className="text-xs text-ink-3">No seasons yet. Add them under Places, Seasons.</p>
        )}
        {(list.seasons ?? []).map((season) => (
          <SeasonTick
            key={season.code}
            season={season}
            tick={ticks.get(season.code)}
            onTick={(on) => setTick(season.code, on)}
            onNote={(note) => setNote(season.code, note)}
            held={held}
            testIdPrefix={testIdPrefix}
          />
        ))}
      </fieldset>
      <Field
        label="Known for"
        htmlFor={`${testIdPrefix}-known-for`}
        hint={`Shown on the place card. Up to ${MAX_KNOWN_FOR} characters.`}
      >
        <textarea
          id={`${testIdPrefix}-known-for`}
          rows={2}
          maxLength={MAX_KNOWN_FOR}
          className={heldFieldClass(inputClass, held)}
          readOnly={held}
          value={knownFor}
          onChange={(e) => onKnownFor(e.target.value)}
          data-testid={`${testIdPrefix}-known-for`}
        />
      </Field>
    </div>
  );
}

SeasonTicksField.propTypes = {
  seasons: PropTypes.arrayOf(PropTypes.shape({ code: PropTypes.string, note: PropTypes.string })).isRequired,
  knownFor: PropTypes.string.isRequired,
  onSeasons: PropTypes.func.isRequired,
  onKnownFor: PropTypes.func.isRequired,
  held: PropTypes.bool.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
};
