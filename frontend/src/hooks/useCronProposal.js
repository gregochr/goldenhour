import { useMemo } from 'react';
import useSchedulePreview from './useSchedulePreview.js';
import { DAY_CODES, parseTimesInput } from '../utils/schedulerEdit.js';
import { UK_ZONE } from '../utils/mapDates.js';

/** Whether two lists hold the same members, in any order. */
const sameMembers = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** What is wrong with the form as typed, or null when it can be asked about. */
function clientMessageFor(parsed, weekly, days) {
  if (!parsed.ok) return parsed.message;
  if (weekly && days.length === 0) return 'Choose at least one day.';
  return null;
}

/**
 * The two sentences the editor shows: its own about what was typed, and the server's about the proposal. The
 * time-format message waits for the field to go idle (or lose focus); the day message answers a toggle at once.
 */
function cronMessages({ parsed, clientMessage, messageIdle, refused, status, preview }) {
  const shownMessage = !parsed.ok && !messageIdle ? null : clientMessage;
  let serverNotice = null;
  if (!clientMessage && refused) serverNotice = preview.error;
  else if (!clientMessage && status === 'failed') serverNotice = "Couldn't check this schedule.";
  return { shownMessage, serverNotice };
}

/**
 * The schedule the cron times editor proposes and what the server says of it. The times go to
 * {@code schedule-preview}; the server builds the cron.
 *
 * <p>{@code blocked} says the proposal cannot be saved: mistyped, not yet checked, refused, or already what a UK job
 * has stored (a UTC job with unchanged times may save: that is the conversion). A save in flight is not counted here.
 *
 * @param {object} args
 * @param {object} args.job the served job
 * @param {{times: string[], days: string[]|null}} args.model the stored schedule in UK time
 * @param {string} args.text the times field's value
 * @param {string[]} args.days the chosen days
 * @param {boolean} args.messageIdle whether the field has gone quiet
 * @returns {{clientMessage: string|null, body: object|null, status: string, preview: object|null, refused: boolean,
 *   ready: boolean, onUtc: boolean, blocked: boolean, shownMessage: string|null, serverNotice: string|null}}
 */
export default function useCronProposal({ job, model, text, days, messageIdle }) {
  const weekly = model.days != null;
  const parsed = useMemo(() => parseTimesInput(text), [text]);
  const clientMessage = clientMessageFor(parsed, weekly, days);

  const body = useMemo(() => {
    if (clientMessage) return null;
    const proposal = { scheduleType: 'CRON', times: parsed.times, timeZone: UK_ZONE };
    if (weekly) proposal.daysOfWeek = DAY_CODES.filter((d) => days.includes(d));
    return proposal;
  }, [clientMessage, parsed, weekly, days]);

  const { status, preview } = useSchedulePreview(job.jobKey, body);
  const refused = status === 'ready' && !preview.valid;
  const onUtc = job.timeZone !== UK_ZONE;
  const unchanged = parsed.ok && sameMembers(parsed.times, model.times)
    && (!weekly || sameMembers(days, model.days));
  const blocked = body == null || status === 'pending' || refused || (!onUtc && unchanged);
  const ready = status === 'ready' && preview.valid;

  return {
    clientMessage, body, status, preview, refused, ready, onUtc, blocked,
    ...cronMessages({ parsed, clientMessage, messageIdle, refused, status, preview }),
  };
}
