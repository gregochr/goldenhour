import { useState } from 'react';
import PropTypes from 'prop-types';
import { setRewind } from '../../utils/rewind.js';
import { customInRange, DAY_MS } from './rewindBounds.js';

/** A Date as a `datetime-local` value in the browser's own zone, "YYYY-MM-DDTHH:MM". */
function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * A moment of your own: a date-time field and its Rewind button, offered while the events load and after they
 * fail to, so it does not depend on them.
 */
export default function RewindCustomMoment({ maxAgeDays }) {
  const [custom, setCustom] = useState('');

  // Read at render so the bounds move with the clock while the view stays open.
  const wallNow = new Date();

  const rewindToCustom = () => {
    if (!customInRange(custom, new Date(), maxAgeDays)) return;
    setRewind(new Date(custom).toISOString());
  };

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <label className="text-xs text-ink-3" htmlFor="rewind-custom">
        Or a moment of your own, in your browser’s time zone — within the last {maxAgeDays} days.
        This week shows only the days the current briefing holds.
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="rewind-custom"
          type="datetime-local"
          value={custom}
          min={toLocalInputValue(new Date(wallNow.getTime() - maxAgeDays * DAY_MS))}
          max={toLocalInputValue(wallNow)}
          onChange={(e) => setCustom(e.target.value)}
          className="rounded border border-edge bg-surface px-2 py-1 text-sm text-ink max-[639px]:min-h-11"
          data-testid="rewind-custom"
        />
        <button
          type="button"
          data-testid="rewind-custom-go"
          disabled={!customInRange(custom, wallNow, maxAgeDays)}
          onClick={rewindToCustom}
          className="rounded bg-surface border border-edge px-3 py-1 text-xs font-semibold text-ink hover:border-on disabled:cursor-not-allowed disabled:opacity-40 max-[639px]:min-h-11"
        >
          Rewind
        </button>
      </div>
    </div>
  );
}

RewindCustomMoment.propTypes = {
  maxAgeDays: PropTypes.number.isRequired,
};
