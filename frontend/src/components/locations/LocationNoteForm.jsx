import PropTypes from 'prop-types';
import { heldButtonClass, heldFieldClass, Field } from './LocationFormParts.jsx';
import { inputClass, textButtonClass } from '../users/userFormClasses.js';
import { PANEL_EDIT_FORM_ATTR, PANEL_SAVE_OUT_ATTR } from '../../hooks/usePanelEscape.js';
import useShownError, { ERROR_SCROLL_MARGIN } from '../../hooks/useShownError.js';
import { ukDateStr } from '../../utils/mapDates.js';
import { NOTE_SECTIONS } from '../../utils/locationNote.js';

/** Remove (a stored note only), Cancel and Save: each {@code aria-disabled} while a write is out. */
function NoteFormActions({ busy = null, onSave, onCancel, onRemove = null }) {
  const held = busy != null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {onRemove && (
        <button
          type="button"
          className={`${textButtonClass} mr-auto ${heldButtonClass}`}
          onClick={() => { if (!held) onRemove(); }}
          aria-disabled={held || undefined}
          data-testid="location-note-remove"
        >
          {busy === 'remove' ? 'Removing…' : 'Remove note'}
        </button>
      )}
      <button
        type="button"
        className={`${textButtonClass} ${heldButtonClass}`}
        onClick={() => { if (!held) onCancel(); }}
        aria-disabled={held || undefined}
        data-testid="location-note-cancel"
      >
        Cancel
      </button>
      <button
        type="button"
        className={`btn-primary text-sm max-[639px]:min-h-11 ${heldButtonClass} aria-disabled:hover:bg-on`}
        onClick={() => { if (!held) onSave(); }}
        aria-disabled={held || undefined}
        data-testid="location-note-save"
      >
        {busy === 'save' ? 'Saving…' : 'Save note'}
      </button>
    </div>
  );
}

NoteFormActions.propTypes = {
  busy: PropTypes.oneOf(['save', 'remove']),
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  onRemove: PropTypes.func,
};

/**
 * The access note's own form, in place in its panel section: four text sections, the private source and the date
 * checked, with its own Save, Cancel and (for a stored note) Remove. While a write is out the fields are read-only
 * and the buttons {@code aria-disabled}; Esc then does nothing ({@link PANEL_SAVE_OUT_ATTR}).
 *
 * @param {object} props
 * @param {object} props.draft the fields, every one a string
 * @param {(field: string, value: string) => void} props.onChange
 * @param {?('save'|'remove')} [props.busy] the write that is out
 * @param {string} [props.error] why the last write failed
 * @param {{current: HTMLElement|null}} props.firstRef set to the first field
 * @param {() => void} props.onSave
 * @param {() => void} props.onCancel
 * @param {?(() => void)} [props.onRemove] asks to remove; null when there is no stored note
 */
export default function LocationNoteForm({
  draft, onChange, busy = null, error = '', firstRef, onSave, onCancel, onRemove = null,
}) {
  const held = busy != null;
  const body = useShownError(error, null, 'location-note-form-error');
  const fieldClass = heldFieldClass(inputClass, held);
  // The real date, not the rewound one: it bounds a date the server judges against the real today.
  const today = ukDateStr(new Date());
  const marks = { [PANEL_EDIT_FORM_ATTR]: '', [PANEL_SAVE_OUT_ATTR]: held ? '' : undefined };
  return (
    <div ref={body} className="space-y-3" data-testid="location-note-form" {...marks}>
      {NOTE_SECTIONS.map(({ field, label }, index) => (
        <Field key={field} label={label} htmlFor={`location-note-${field}`}>
          <textarea
            id={`location-note-${field}`}
            ref={index === 0 ? firstRef : undefined}
            className={`${fieldClass} resize-y`}
            rows={3}
            value={draft[field]}
            readOnly={held}
            onChange={(e) => onChange(field, e.target.value)}
            data-testid={`location-note-input-${field}`}
          />
        </Field>
      ))}
      <p className="text-xs text-ink-3">Up to 600 characters in each. Plain text; leave a box empty to leave it out.</p>
      <Field label="Where this came from" htmlFor="location-note-source" hint="Only shown here.">
        <input
          id="location-note-source"
          type="text"
          className={fieldClass}
          value={draft.source}
          readOnly={held}
          onChange={(e) => onChange('source', e.target.value)}
          data-testid="location-note-input-source"
        />
      </Field>
      <Field
        label="Checked on"
        htmlFor="location-note-checked-on"
        hint="Only after a visit, or confirmation from the landowner or operator. Changing the text keeps the date."
      >
        <input
          id="location-note-checked-on"
          type="date"
          className={fieldClass}
          max={today}
          value={draft.checkedOn}
          readOnly={held}
          onChange={(e) => onChange('checkedOn', e.target.value)}
          data-testid="location-note-input-checked-on"
        />
      </Field>
      {error && (
        <p className={`text-xs text-danger ${ERROR_SCROLL_MARGIN}`} role="alert" data-testid="location-note-form-error">
          {error}
        </p>
      )}
      <NoteFormActions busy={busy} onSave={onSave} onCancel={onCancel} onRemove={onRemove} />
    </div>
  );
}

LocationNoteForm.propTypes = {
  draft: PropTypes.shape({
    beforeText: PropTypes.string,
    parkingText: PropTypes.string,
    otherHoursText: PropTypes.string,
    tideText: PropTypes.string,
    source: PropTypes.string,
    checkedOn: PropTypes.string,
  }).isRequired,
  onChange: PropTypes.func.isRequired,
  busy: PropTypes.oneOf(['save', 'remove']),
  error: PropTypes.string,
  firstRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  onRemove: PropTypes.func,
};
