import { useState } from 'react';
import { cronEditorModel } from '../utils/schedulerEdit.js';
import { SCHEDULE_CRON } from '../utils/schedulerView.js';

/**
 * Which cron editor an edit opened with, decided once when Edit is pressed: a poll that re-serves the job mid-edit
 * must never swap the times editor and the raw field (state adjusted while rendering, the pattern React documents).
 *
 * @param {object} job the served job
 * @param {boolean} editing whether the job's editor is open
 * @returns {{times: string[], days: string[]|null}|null} the times editor's model, or null when the raw field (or no
 *   cron editor) is wanted
 */
export default function useFrozenCronModel(job, editing) {
  const [frozen, setFrozen] = useState(null);
  if (editing && frozen === null) {
    setFrozen({ model: job.scheduleType === SCHEDULE_CRON ? cronEditorModel(job) : null });
  } else if (!editing && frozen !== null) {
    setFrozen(null);
  }
  return frozen?.model ?? null;
}
