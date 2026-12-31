import { useCallback, useEffect, useState } from 'react';
import { getRewindEvents } from '../api/rewindApi.js';
import RewindCustomMoment from './rewind/RewindCustomMoment.jsx';
import RewindEventRow from './rewind/RewindEventRow.jsx';
import { DEFAULT_MAX_AGE_DAYS } from './rewind/rewindBounds.js';

export { customInRange } from './rewind/rewindBounds.js';

/**
 * Admin tool: rewind the app to just before a recent solar event, so the Plan and Map tabs render
 * the forecast as it stood then — for a screenshot of the forecast that sent you out, taken after
 * you got back.
 *
 * <p>Sets nothing on the server. Choosing a moment writes the module-level rewind
 * (`utils/rewind.js`); from then on every GET carries it as {@code X-Rewind-To}, every client clock
 * read answers with it, and the whole app remounts (`App.jsx`'s `RewindGate`) on the moment chosen.
 * The bar above every page names the moment and is the way back, and so is a reload — which is
 * why this view does not repeat it.
 */
export default function RewindView() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await getRewindEvents());
      setError(null);
    } catch {
      setError('Failed to load the recent solar events');
    }
  }, []);

  useEffect(() => {
    void (async () => { await load(); })();
  }, [load]);

  const maxAgeDays = data?.maxAgeDays ?? DEFAULT_MAX_AGE_DAYS;

  return (
    <div className="flex flex-col gap-5" data-testid="rewind-view">
      <p className="text-sm text-ink-2">
        Rewind the app to just before a solar event that has passed. This week and the map then render
        the forecast as it stood at that moment — that window live, its verdict, ratings and best bet in
        place — so you can screenshot the forecast that sent you out after you have got back.
      </p>

      {error && <p className="text-sm text-danger">{error}</p>}
      {!error && !data && <p className="text-sm text-ink-3">Loading…</p>}

      {data && (
        <ul className="flex flex-col gap-2" data-testid="rewind-events" aria-label="Recent solar events">
          {data.events.length === 0 && (
            <li className="text-sm text-ink-3">No sky locations to time an event across.</li>
          )}
          {data.events.map((event) => (
            <RewindEventRow
              key={`${event.date}-${event.eventType}`}
              event={event}
              briefingGeneratedAt={data.briefingGeneratedAt}
            />
          ))}
        </ul>
      )}

      <RewindCustomMoment maxAgeDays={maxAgeDays} />

      <p className="text-xs text-ink-3">
        A rewind turns the clock back, not the data: you see today’s forecast as of that moment, and
        hot topics are recomputed from today’s readings. It is yours alone — nothing is set on the
        server, no other user sees it, and a reload or sign-out ends it.
      </p>
    </div>
  );
}
