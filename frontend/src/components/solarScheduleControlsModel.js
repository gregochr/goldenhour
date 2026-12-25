import {
  MAX_OFFSET_MINUTES,
  MIN_OFFSET_MINUTES,
  describeSolarRule,
  formatUkDateTime,
  nextPreviewFire,
} from '../utils/schedulerSolar.js';

/**
 * The server's own sentence for a rejected request, else a fallback.
 *
 * @param {object} err - the rejected axios error
 * @param {string} fallback - what to say when the response carries no {@code error}
 * @returns {string} the message to show
 */
export function errorMessage(err, fallback) {
  return err?.response?.data?.error ?? fallback;
}

/**
 * The "Next fire before" text of the switch dialog.
 *
 * @param {string|undefined} nextFireTime - the job's next fire instant, if scheduled
 * @returns {string} the formatted UK date-time, or {@code not scheduled}
 */
export function switchBeforeText(nextFireTime) {
  return nextFireTime ? formatUkDateTime(nextFireTime) : 'not scheduled';
}

/**
 * The "Next fire after" text when the rule being confirmed is the preview's own rule.
 *
 * @param {object} previewJob - this job's entry in the solar preview
 * @param {string} event - SUNRISE or SUNSET
 * @param {number} offsetMinutes - the validated offset
 * @param {number} openedAt - epoch millis when the dialog opened
 * @param {string} cronWords - the job's stored cron in words (UK time)
 * @returns {string} the sentence to show
 */
function previewedAfterText(previewJob, event, offsetMinutes, openedAt, cronWords) {
  const rule = describeSolarRule(event, offsetMinutes);
  const next = nextPreviewFire(previewJob, openedAt);
  const today = previewJob.today;
  if (today?.fallback) {
    // The scheduler fires today on the stored cron, which may still be ahead: quoting
    // tomorrow's solar fire here would skip a fire that is going to happen.
    const reason = today.fallbackReason ? ` (${today.fallbackReason})` : '';
    return (
      `Today falls back to the stored cron${reason}: ${cronWords || 'the stored cron time'}` +
      (next ? `; then ${formatUkDateTime(next)}, ${rule} every day` : '')
    );
  }
  return next
    ? `${formatUkDateTime(next)}, then ${rule} every day`
    : 'cannot be previewed (the calculation falls back to the stored cron)';
}

/**
 * The "Next fire after" text of the switch dialog.
 *
 * @param {object} args
 * @param {boolean} args.toCron - true when switching back to the stored cron
 * @param {{ok: boolean, value?: number}} args.check - the validated offset
 * @param {object|null} args.previewJob - this job's entry in the solar preview, if loaded
 * @param {string} args.event - SUNRISE or SUNSET as edited
 * @param {number} args.openedAt - epoch millis when the dialog opened
 * @param {string} args.cronWords - the job's stored cron in words (UK time)
 * @returns {string} the sentence to show
 */
export function switchAfterText({ toCron, check, previewJob, event, openedAt, cronWords }) {
  if (toCron) {
    return `${cronWords || 'the stored cron time'} (the stored cron, UK time)`;
  }
  if (!check.ok) {
    return `Enter a valid offset (${MIN_OFFSET_MINUTES}–${MAX_OFFSET_MINUTES} minutes).`;
  }
  if (previewJob && event === previewJob.solarEvent && check.value === previewJob.offsetMinutes) {
    return previewedAfterText(previewJob, event, check.value, openedAt, cronWords);
  }
  return `${describeSolarRule(event, check.value)}: not previewed for an edited rule`;
}

/**
 * The body of the schedule-type request the switch dialog sends.
 *
 * @param {boolean} toCron - true when switching back to the stored cron
 * @param {string} event - SUNRISE or SUNSET as edited
 * @param {{value?: number}} check - the validated offset
 * @returns {object} the request body
 */
export function switchRequestBody(toCron, event, check) {
  return toCron
    ? { scheduleType: 'CRON' }
    : { scheduleType: 'SOLAR_OFFSET', solarEvent: event, solarOffsetMinutes: check.value };
}

/**
 * The offset the edit form starts from: the stored one, if it is a finite number.
 *
 * @param {object} job - the scheduler job row
 * @returns {number|null} the stored offset, or null when none is stored
 */
export function storedOffsetOf(job) {
  return Number.isFinite(job.solarOffsetMinutes) ? job.solarOffsetMinutes : null;
}

/**
 * The validation message for the fallback cron field.
 *
 * @param {string} cron - the cron as typed
 * @returns {string|null} the message, or null when the cron is not blank
 */
export function cronErrorFor(cron) {
  return cron.trim() ? null : 'Enter the fallback cron; it cannot be blank.';
}

/**
 * Whether the edit form differs from the stored job.
 *
 * @param {object} job - the scheduler job row
 * @param {string} event - SUNRISE or SUNSET as edited
 * @param {number} offset - the offset as edited
 * @param {number|null} stored - the stored offset
 * @param {string} cron - the cron as typed
 * @returns {boolean} true when something changed
 */
export function isEditChanged(job, event, offset, stored, cron) {
  return event !== job.solarEvent || offset !== stored || cron.trim() !== job.cronExpression?.trim();
}

/**
 * Whether the cron must be saved (it differs from the stored one).
 *
 * @param {object} job - the scheduler job row
 * @param {string} cron - the cron as typed
 * @returns {boolean} true when the cron changed
 */
export function cronNeedsSave(job, cron) {
  return cron.trim() !== job.cronExpression?.trim();
}

/**
 * Whether the rule must be saved (event or validated offset differs from the stored one).
 *
 * @param {object} job - the scheduler job row
 * @param {string} event - SUNRISE or SUNSET as edited
 * @param {{value?: number}} check - the validated offset
 * @returns {boolean} true when the rule changed
 */
export function ruleNeedsSave(job, event, check) {
  return event !== job.solarEvent || check.value !== job.solarOffsetMinutes;
}

/**
 * The sentence shown when the cron was saved but the rule was not.
 *
 * @param {string} message - the server's (or fallback) sentence
 * @returns {string} the sentence to show
 */
export function partialSaveMessage(message) {
  return `The fallback cron was saved, but the sun-relative rule was not: ${message}`;
}
