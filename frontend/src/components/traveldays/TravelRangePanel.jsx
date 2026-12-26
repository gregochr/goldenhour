import { useId, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import PanelSection from '../data/PanelSection.jsx';
import KvList from '../data/KvList.jsx';
import TravelRangeForm from './TravelRangeForm.jsx';
import useTravelRangeForm from '../../hooks/useTravelRangeForm.js';
import useRemoveRange from '../../hooks/useRemoveRange.js';
import useTravelWrites from '../../hooks/useTravelWrites.js';
import useRefusedFocus from '../../hooks/useRefusedFocus.js';
import { UNANSWERED_SAVE } from '../../utils/placeSentences.js';
import { reportGone, reportRefusal, trackWrite } from '../../utils/travelWrites.js';
import { BUSY_BUTTON } from '../../utils/busyButton.js';
import { updateTravelDay } from '../../api/travelDayApi.js';
import { PANEL_EDIT_FORM_ATTR } from '../../hooks/usePanelEscape.js';
import { textButtonClass } from '../users/userFormClasses.js';
import {
  formatDay, lengthText, rangeText, whenText,
} from '../../utils/travelDays.js';

/**
 * The panel while a range is being edited: the shared fields, saved with the PUT. A save calls {@code onSaved},
 * saying whether this form is still shown; a refusal shows under its field (or under the form when it names none).
 */
function RangeEditPanel({
  range, title, meta, held, onSaved, onGone, onCancel, onClose, onSavingChange, onUnanswered,
}) {
  // Its own save may still be out, sent before this panel was opened; a second must not join it.
  const { out } = useTravelWrites();
  const busy = held || out.some((write) => write.kind === 'save' && write.id === range.id);
  const served = { startDate: range.startDate, endDate: range.endDate, note: range.note ?? '' };
  // Set when the save found the range already removed, which is not a save.
  const gone = useRef(false);
  const {
    form, errors, formError, saving, set, follow, submit, isShown, refused,
  } = useTravelRangeForm(
    served,
    async (payload) => {
      try {
        await trackWrite('save', range.id, updateTravelDay(range.id, payload));
      } catch (err) {
        if (err?.response?.status !== 404) throw err;
        gone.current = true;
        reportGone(range.id, { startDate: range.startDate, endDate: range.endDate });
        void onGone();
      }
    },
    'Failed to save travel range',
    onSavingChange,
    {
      onUnseenRefusal: (message, days, unanswered) => reportRefusal({
        kind: 'save', id: range.id, days, message, unanswered,
      }),
      lost: { text: UNANSWERED_SAVE, read: onUnanswered },
    },
  );
  useRefusedFocus(refused, 'travel-edit', 'travel-edit-save');
  // The range can change under an open form (an earlier save read back): each field not typed in follows it.
  const [seen, setSeen] = useState(served);
  if (Object.keys(served).some((field) => served[field] !== seen[field])) {
    setSeen(served);
    Object.keys(served).filter((field) => form[field] === seen[field])
      .forEach((field) => follow(field, served[field]));
  }
  async function handleSave() {
    if (busy) return;
    if (await submit() && !gone.current) onSaved(isShown());
  }
  const footer = (
    <div className="flex items-center justify-end gap-3 px-[18px] py-3 max-[639px]:px-4">
      <button type="button" className={textButtonClass} onClick={onCancel} disabled={saving} data-testid="travel-edit-cancel">
        Cancel
      </button>
      <button
        type="submit"
        form="travel-edit-form"
        className={`btn-primary max-[639px]:min-h-11 ${BUSY_BUTTON}`}
        disabled={saving}
        aria-disabled={busy && !saving ? 'true' : undefined}
        data-testid="travel-edit-save"
      >
        {saving || busy ? 'Saving\u2026' : 'Save'}
      </button>
    </div>
  );
  return (
    <PanelShell
      title={title}
      subtitle={<span data-testid="travel-panel-meta">{meta}</span>}
      onClose={onClose}
      testIdPrefix="travel-panel"
      testId="travel-edit-panel"
      footer={footer}
    >
      <div className="flex flex-col gap-4 px-[18px] py-4 max-[639px]:px-4" {...{ [PANEL_EDIT_FORM_ATTR]: '' }}>
        <TravelRangeForm idPrefix="travel-edit" form={form} errors={errors} onChange={set} onSubmit={handleSave} disabled={saving} />
        {formError && (
          <p className="text-xs text-danger" role="alert" data-testid="travel-edit-error">{formError}</p>
        )}
      </div>
    </PanelShell>
  );
}

RangeEditPanel.propTypes = {
  range: PropTypes.shape({
    id: PropTypes.number.isRequired,
    startDate: PropTypes.string.isRequired,
    endDate: PropTypes.string.isRequired,
    note: PropTypes.string,
  }).isRequired,
  title: PropTypes.string.isRequired,
  meta: PropTypes.string.isRequired,
  held: PropTypes.bool.isRequired,
  onSaved: PropTypes.func.isRequired,
  onGone: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onSavingChange: PropTypes.func.isRequired,
  onUnanswered: PropTypes.func.isRequired,
};

/**
 * One row, as the design draws it (no mono section label over the same words): the words on the left, the danger Remove
 * on the right, stacking when the panel is narrow. Its state is the panel's, so the editor covering it loses nothing.
 */
function RemoveRangeRow({ headingId, rangeId, removing, error, onRemove }) {
  return (
    <section
      aria-labelledby={headingId}
      className="px-[18px] py-[14px] max-[639px]:px-4"
      data-testid="travel-panel-remove-section"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-48">
          <p id={headingId} className="text-ctl text-ink">Remove range</p>
          <p className="mt-0.5 text-row text-ink-2">These days are forecast again from the next run.</p>
        </div>
        <button
          type="button"
          className="min-w-[6.75rem] rounded-lg border border-danger px-3 py-1.5 text-sm font-medium text-danger transition-colors hover:bg-danger/10 focus-visible:outline-2 focus-visible:outline-focus aria-disabled:opacity-40 max-[639px]:min-h-11"
          aria-disabled={removing ? 'true' : undefined}
          onClick={onRemove}
          data-testid={`travel-day-delete-${rangeId}`}
        >
          {removing ? 'Removing…' : 'Remove'}
        </button>
      </div>
      {error && (
        <p className="mt-2 text-xs text-danger" role="alert" data-testid="travel-remove-error">{error}</p>
      )}
    </section>
  );
}

RemoveRangeRow.propTypes = {
  headingId: PropTypes.string.isRequired,
  rangeId: PropTypes.number.isRequired,
  removing: PropTypes.bool.isRequired,
  error: PropTypes.string.isRequired,
  onRemove: PropTypes.func.isRequired,
};

/**
 * The Travel days range panel (runs-redesign-plan.md §5.6): the range as its title, "{n} days · {when}" as its meta,
 * then Range (From, To, Note, with Edit), Effect, and a Remove range row (the words left, the coral Remove right). Edit swaps the Range values for the shared form
 * and a Cancel / Save footer; Remove needs no confirmation (the handoff's call) and is guarded against a double
 * press.
 *
 * @param {object} props
 * @param {object} props.range the served range
 * @param {Date} props.now the real clock
 * @param {boolean} props.editing whether the editor is open
 * @param {() => void} props.onEditStart opens the editor
 * @param {() => void} props.onEditCancel closes it without saving
 * @param {() => void} props.onSaved called after a save, to reload the ranges and close the editor
 * @param {() => void} props.onRemoved called after the range was removed, here or (as a write found) elsewhere
 * @param {() => void} props.onUnanswered reads the list again after a save that had no answer
 * @param {boolean} [props.saveHeld] whether an earlier view's save of this range is still to be read back
 * @param {boolean} [props.removeHeld] the same for its removal
 * @param {() => void} props.onClose closes the panel
 * @param {(saving: boolean) => void} props.onSavingChange told when a save or a remove starts and ends
 */
export default function TravelRangePanel({
  range, now, editing, onEditStart, onEditCancel, onSaved, onRemoved, saveHeld = false, removeHeld = false,
  onClose, onSavingChange, onUnanswered,
}) {
  const { removing, removeError, remove } = useRemoveRange(range.id, {
    held: removeHeld, days: { startDate: range.startDate, endDate: range.endDate }, onRemoved, onSavingChange, onUnanswered,
  });
  const removeHeadingId = useId();

  const title = rangeText(range, now);
  const meta = `${lengthText(range.startDate, range.endDate)} · ${whenText(range, now)}`;

  if (editing) {
    return <RangeEditPanel
        range={range}
        title={title}
        meta={meta}
        held={saveHeld}
        onSaved={onSaved}
        onGone={onRemoved}
        onUnanswered={onUnanswered}
        onCancel={onEditCancel}
        onClose={onClose}
        onSavingChange={onSavingChange}
      />;
  }

  return (
    <PanelShell
      title={title}
      subtitle={<span data-testid="travel-panel-meta">{meta}</span>}
      onClose={onClose}
      testIdPrefix="travel-panel"
    >
      <PanelSection
        label="Range"
        testId="travel-panel-range"
        action={(
          <button
            type="button"
            className={`${textButtonClass} aria-disabled:opacity-40 aria-disabled:cursor-not-allowed`}
            aria-disabled={removing ? 'true' : undefined}
            onClick={() => { if (!removing) onEditStart(); }}
            data-testid="travel-panel-edit"
          >
            Edit
          </button>
        )}
      >
        <KvList
          items={[
            { label: 'From', value: formatDay(range.startDate, now), mono: true, testId: 'travel-panel-from' },
            { label: 'To', value: formatDay(range.endDate, now), mono: true, testId: 'travel-panel-to' },
            { label: 'Note', value: range.note, testId: 'travel-panel-note' },
          ]}
        />
      </PanelSection>
      <PanelSection label="Effect" testId="travel-panel-effect">
        <p className="text-ctl text-ink-2">
          This week shows these as Away. No forecast is generated for them, so nothing is rated.
        </p>
      </PanelSection>
      <RemoveRangeRow
        headingId={removeHeadingId}
        rangeId={range.id}
        removing={removing}
        error={removeError}
        onRemove={remove}
      />
    </PanelShell>
  );
}

TravelRangePanel.propTypes = {
  range: PropTypes.shape({
    id: PropTypes.number.isRequired,
    startDate: PropTypes.string.isRequired,
    endDate: PropTypes.string.isRequired,
    note: PropTypes.string,
  }).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  editing: PropTypes.bool.isRequired,
  onEditStart: PropTypes.func.isRequired,
  onEditCancel: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
  onRemoved: PropTypes.func.isRequired,
  saveHeld: PropTypes.bool,
  removeHeld: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  onSavingChange: PropTypes.func.isRequired,
  onUnanswered: PropTypes.func.isRequired,
};
