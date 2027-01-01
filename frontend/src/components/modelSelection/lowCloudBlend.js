import { formatInstantUk } from '../../utils/conversions.js';

/**
 * The checkboxes of the low-cloud blend card, per batch tab. Each list is a ladder, in the order drawn: the setting in
 * force ticks its own box and every box above it, and no box ticked is {@code OFF}.
 */

const RECORD = {
  setting: 'RECORD',
  label: 'Record what it says, next to the figure we use now. Ratings do not change.',
};

export const BLEND_CARDS = {
  BATCH_NEAR_TERM: {
    scope: 'NEAR',
    served: 'near',
    rungs: [RECORD, { setting: 'RESCUE', label: 'Give places ruled out for low cloud a second chance. Changes ratings.' }],
    starts: 'Starts with the next forecast run.',
  },
  BATCH_FAR_TERM: {
    scope: 'FURTHER',
    served: 'further',
    rungs: [
      RECORD,
      { setting: 'TWO_DAYS', label: 'Use it two days ahead, wherever it is available. Changes ratings.' },
      { setting: 'TWO_AND_THREE_DAYS', label: 'Use it three days ahead as well. Changes ratings.' },
    ],
    starts: 'Starts with the next overnight run. Settled areas may keep their current rating for up to a day and a half.',
  },
};

/** How many boxes a setting ticks: none for OFF (or a setting this tab does not know). */
export function levelOf(rungs, setting) {
  return rungs.findIndex((rung) => rung.setting === setting) + 1;
}

/**
 * The setting a press on box {@code index} asks for: unticking a box unticks those below it, ticking one ticks those
 * above it.
 */
export function settingAfterPress(rungs, current, index) {
  const level = levelOf(rungs, current) > index ? index : index + 1;
  return level === 0 ? 'OFF' : rungs[level - 1].setting;
}

/** "4 Jan 2027, 09:12" on the UK calendar and clock, or null for no instant. */
export function ukWhen(value) {
  const date = formatInstantUk(value, { day: 'numeric', month: 'short', year: 'numeric' });
  if (!date) return null;
  return `${date}, ${formatInstantUk(value, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
}
