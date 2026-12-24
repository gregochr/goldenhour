import { EVENT_KIND } from '../../utils/mapEvents.js';
import { useEffect } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useLiveNight({ eventsOut, nightOut, nightRowsOut, props, windowStateOut }) {
  const { auroraNight } = nightOut;
  const { autoEventType } = props;
  const { eventType, setEventType, userHasOverriddenEvent } = windowStateOut;
  const { mapEvents } = eventsOut;
  const { noForecastAtAll, realAlert } = nightRowsOut;
  /**
   * A map with NO solar row opens on the live aurora night (overlay convergence C3, plan §3 C3).
   * `hideDayCard` is the precedent for a tab that stands with no event; this is the same tab with
   * one night to offer — the night's row LIVE or STORED (a stored run is selected for the same reason:
   * the selected-night fetch that gives its row a best is made only in aurora mode). ⚠️ Only on the
   * aurora-only tab: a real alert, NO forecast row anywhere (`noForecastAtAll` — derived from the
   * locations, so a hides-only forecast, whose comfort card must stay, never enters aurora), no solar
   * row and no event named by the forecast (`autoEventType`). A map that has any solar window opens
   * exactly as it always did, and only until the reader makes a choice (`userHasOverriddenEvent`). The
   * effect runs on the row's arrival, not on mount: the night's row appears once the alert is known.
   */
  const liveNightOnlyRow = realAlert && noForecastAtAll && !autoEventType
    && !mapEvents.some((row) => row.kind === EVENT_KIND.SOLAR)
    && mapEvents.some((row) => row.kind === EVENT_KIND.AURORA && row.date === auroraNight);
  useEffect(() => {
    if (!liveNightOnlyRow || userHasOverriddenEvent || eventType === 'AURORA') return;
    (async () => setEventType('AURORA'))();
  }, [liveNightOnlyRow, userHasOverriddenEvent, eventType]);
}