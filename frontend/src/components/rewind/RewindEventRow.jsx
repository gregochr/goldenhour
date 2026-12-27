import PropTypes from 'prop-types';
import { setRewind } from '../../utils/rewind.js';
import { formatDateLabel, formatEventTimeUk } from '../../utils/conversions.js';

const EVENT_WORD = { SUNRISE: 'Sunrise', SUNSET: 'Sunset' };

/** "Sun 4 Oct" for a YYYY-MM-DD date — the app's own day label, never "Today"/"Tomorrow" here. */
function dayLabel(dateStr) {
  return formatDateLabel(dateStr, undefined, true);
}

/**
 * One recent solar event: its times across the roster, why it cannot be rewound to if it cannot, and the button
 * that rewinds the app to just before it.
 */
export default function RewindEventRow({ event, briefingGeneratedAt = null }) {
  const rewindToEvent = () => {
    setRewind(event.rewindTo, { date: event.date, eventType: event.eventType });
  };

  const builtAfter = briefingGeneratedAt
    && new Date(briefingGeneratedAt).getTime() > new Date(event.rewindTo).getTime();
  // Passed, and its day is still in the current briefing: the briefing is rebuilt for the real
  // today onward every cycle, and the Plan tab can only show a day that build kept — a rewind to
  // a day it dropped would restore the Map tab and leave the Plan tab empty (Codex review, #998).
  const offerable = event.passed && event.inBriefing;

  const key = `${event.date}-${event.eventType}`;

  return (
    <li
      data-testid={`rewind-event-${key}`}
      className="flex flex-wrap items-center justify-between gap-3 rounded border border-line bg-surface px-3 py-2"
    >
      <div className="flex flex-col">
        <span className="text-sm text-ink">
          {EVENT_WORD[event.eventType] ?? event.eventType} · {dayLabel(event.date)}
        </span>
        <span className="text-xs text-ink-3">
          {formatEventTimeUk(event.earliest)}–{formatEventTimeUk(event.latest)} UK across
          {' '}{event.locationCount} {event.locationCount === 1 ? 'location' : 'locations'}
          {event.passed ? '' : ' · still ahead'}
          {event.passed && !event.inBriefing ? ' · no longer in the forecast' : ''}
        </span>
        {event.passed && !event.inBriefing && (
          <span className="text-xs text-ink-3" data-testid={`rewind-not-briefed-${key}`}>
            The briefing has been rebuilt since and no longer holds this day, so This week
            cannot show it.
          </span>
        )}
        {event.passed && builtAfter && (
          <span className="text-xs text-ink-3" data-testid={`rewind-built-after-${key}`}>
            Forecast last built {formatEventTimeUk(briefingGeneratedAt)} UK, after this
            moment — a passed window is not re-scored, so it normally still matches.
          </span>
        )}
      </div>
      <button
        type="button"
        data-testid={`rewind-to-${key}`}
        disabled={!offerable}
        aria-label={`Rewind to ${formatEventTimeUk(event.rewindTo)}, before the ${(EVENT_WORD[event.eventType] ?? event.eventType).toLowerCase()} of ${dayLabel(event.date)}`}
        onClick={rewindToEvent}
        className="rounded bg-surface border border-edge px-3 py-1 text-xs font-semibold text-ink hover:border-on disabled:cursor-not-allowed disabled:opacity-40 max-[639px]:min-h-11"
      >
        Rewind to {formatEventTimeUk(event.rewindTo)}
      </button>
    </li>
  );
}

RewindEventRow.propTypes = {
  event: PropTypes.shape({
    date: PropTypes.string.isRequired,
    eventType: PropTypes.string.isRequired,
    earliest: PropTypes.string,
    latest: PropTypes.string,
    rewindTo: PropTypes.string.isRequired,
    passed: PropTypes.bool,
    inBriefing: PropTypes.bool,
    locationCount: PropTypes.number,
  }).isRequired,
  briefingGeneratedAt: PropTypes.string,
};
