import { useState } from 'react';
import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import TravelRangeForm from './TravelRangeForm.jsx';
import useTravelRangeForm from '../../hooks/useTravelRangeForm.js';
import { addTravelDay } from '../../api/travelDayApi.js';
import { PANEL_EDIT_FORM_ATTR } from '../../hooks/usePanelEscape.js';
import { textButtonClass } from '../users/userFormClasses.js';
import { reportRefusal, trackWrite } from '../../utils/travelWrites.js';
import { BUSY_BUTTON } from '../../utils/busyButton.js';
import useRefusedFocus from '../../hooks/useRefusedFocus.js';
import { formatDay, lengthText } from '../../utils/travelDays.js';
import { UNANSWERED_ADD } from '../../utils/placeSentences.js';

/** What the dates come to, once they make a range. */
function AddSummary({ startDate, endDate, now }) {
  return (
    <div className="rounded-md border border-line bg-chip px-3 py-2" data-testid="travel-add-summary">
      <p className="tabular-nums text-row text-ink">{lengthText(startDate, endDate)}</p>
      <p className="mt-0.5 text-xs text-ink-2">
        {formatDay(startDate, now)} to {formatDay(endDate, now)}, both included.
      </p>
    </div>
  );
}

AddSummary.propTypes = {
  startDate: PropTypes.string.isRequired,
  endDate: PropTypes.string.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
};

/** Cancel and Add range; the submit looks busy while its own save, or an earlier view's add, is out. */
function AddFooter({ saving, held, onClose }) {
  return (
    <div className="flex items-center justify-end gap-3 px-[18px] py-3 max-[639px]:px-4">
      <button type="button" className={textButtonClass} onClick={onClose} disabled={saving} data-testid="travel-add-cancel">
        Cancel
      </button>
      <button
        type="submit"
        form="travel-day-form"
        className={`btn-primary max-[639px]:min-h-11 ${BUSY_BUTTON}`}
        disabled={saving}
        aria-disabled={held && !saving ? 'true' : undefined}
        data-testid="travel-day-add"
      >
        {saving || held ? 'Adding…' : 'Add range'}
      </button>
    </div>
  );
}

AddFooter.propTypes = {
  saving: PropTypes.bool.isRequired,
  held: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
};

/**
 * Add travel days, in the panel (runs-redesign-plan.md §5.6): From and To in two columns, an optional note, a summary
 * box once the dates make a range, and Cancel / Add range in the footer. Validation is the screen's long-standing
 * (both dates; end not before start); a refusal from the server shows under its field.
 *
 * @param {object} props
 * @param {string} [props.initialFrom] the From date to open with (a draft that was dragged first), or ''
 * @param {string} [props.initialTo] the To date to open with, or ''
 * @param {number} [props.fillSeq] the count of fills from the calendar's draft; the panel applies a fill only when
 *   this differs from the value it mounted with, so a fill made for an earlier panel never lands here
 * @param {string} [props.fillStart] the From date of the latest fill
 * @param {string} [props.fillEnd] the To date of the latest fill
 * @param {boolean} [props.held] whether an add sent before this view opened is still to be read back
 * @param {string} [props.refusal] a refusal of the draft bar's add, which this panel stands in front of
 * @param {Date} props.now the real clock, for the year on a date outside this one
 * @param {() => void} props.onClose closes the panel
 * @param {(created: object) => (void|Promise<void>)} props.onCreated told the created range once the server has made it; the
 *   save counts as in flight until it settles (the view reloads in it)
 * @param {(saving: boolean) => void} props.onSavingChange told when a save starts and ends
 * @param {() => void} props.onUnanswered reads the list again after a save that had no answer
 */
export default function TravelAddPanel({
  initialFrom = '', initialTo = '', fillSeq = 0, fillStart = '', fillEnd = '', held = false, refusal = '', now,
  onClose, onCreated, onSavingChange, onUnanswered,
}) {
  const {
    form, errors, formError, saving, set, submit, refused,
  } = useTravelRangeForm(
    { startDate: initialFrom, endDate: initialTo, note: '' },
    async (payload) => { await onCreated(await trackWrite('add', null, addTravelDay(payload), payload)); },
    'Failed to add travel range',
    onSavingChange,
    {
      onUnseenRefusal: (message, days, unanswered) => reportRefusal({
        kind: 'add', id: null, days, message, unanswered,
      }),
      lost: { text: UNANSWERED_ADD, read: onUnanswered },
    },
  );
  useRefusedFocus(refused, 'travel-day', 'travel-day-add');
  // A later fill from the calendar (state adjusted while rendering): the dates change, the typed note stays.
  const [seenSeq, setSeenSeq] = useState(fillSeq);
  if (fillSeq !== seenSeq) {
    setSeenSeq(fillSeq);
    set('startDate', fillStart);
    set('endDate', fillEnd);
  }
  async function handleAdd() {
    if (!held) await submit();
  }
  const valid = form.startDate !== '' && form.endDate !== '' && form.endDate >= form.startDate;

  return (
    <PanelShell
      title="Add travel days"
      subtitle="No forecasts are generated for these dates."
      onClose={onClose}
      testIdPrefix="travel-panel"
      testId="travel-add-panel"
      footer={<AddFooter saving={saving} held={held} onClose={onClose} />}
    >
      <div className="flex flex-col gap-4 px-[18px] py-4 max-[639px]:px-4" {...{ [PANEL_EDIT_FORM_ATTR]: '' }}>
        <TravelRangeForm idPrefix="travel-day" form={form} errors={errors} onChange={set} onSubmit={handleAdd} disabled={saving} />
        {valid && <AddSummary startDate={form.startDate} endDate={form.endDate} now={now} />}
        {formError && (
          <p className="text-xs text-danger" role="alert" data-testid="travel-add-error">{formError}</p>
        )}
        {refusal && (
          <p className="text-xs text-danger" role="alert" data-testid="travel-add-refused">{refusal}</p>
        )}
      </div>
    </PanelShell>
  );
}

TravelAddPanel.propTypes = {
  initialFrom: PropTypes.string,
  initialTo: PropTypes.string,
  fillSeq: PropTypes.number,
  fillStart: PropTypes.string,
  fillEnd: PropTypes.string,
  held: PropTypes.bool,
  refusal: PropTypes.string,
  now: PropTypes.instanceOf(Date).isRequired,
  onClose: PropTypes.func.isRequired,
  onCreated: PropTypes.func.isRequired,
  onSavingChange: PropTypes.func.isRequired,
  onUnanswered: PropTypes.func.isRequired,
};
