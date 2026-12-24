import { bigSeasFor } from '../../utils/bigSeas.js';
import { appNow } from '../../utils/rewind.js';
import { useMemo } from 'react';
import { NO_BIG_SEAS_CHIPS, bigSeasChipItems, dropProtectedBigSeasChips } from '../../utils/bigSeasChips.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapBigSeas({ eventsOut, fieldOut, props, reachOut, spotsOut, zoom }) {
  const { activeMapEvent, mapEvents } = eventsOut;
  const { bigSeas, locations } = props;
  const { driveMinutesFor } = reachOut;
  const { heatOffered } = fieldOut;
  const { labelSpots } = spotsOut;
  /** The pick spots that actually reached the map — what dims the rest and what the camera frames. */
  const askPickSpots = labelSpots.filter((spot) => spot.askPick);
  const askActive = askPickSpots.length > 0;
  // ── The big-seas chips (big-seas plan F2) ─────────────────────────────────────────────────────────
  // ONE list, which both label layers draw and the legend key's condition reads, so the key can never
  // name chips that are not there. Joined to the FULL roster by id, never to `labelSpots`, which drops
  // stood-down places and anything under the star floor (the storm-day case). Imported from the leaf
  // `bigSeasChips.js`, not `mapLabels.js`, so this file keeps clear of `d3-geo` (the lazy chunks').
  const bigSeasSelection = bigSeasFor(bigSeas, activeMapEvent, mapEvents, appNow());
  const bigSeasDay = bigSeasSelection.form === 'full' ? bigSeasSelection.day : null;
  const bigSeasRoster = useMemo(() => {
    if (!bigSeasDay) return null;
    return new Map(locations.map((loc) => [loc.id, {
      name: loc.name,
      lat: loc.lat,
      lon: loc.lon,
      regionName: loc.regionName,
      driveMinutes: driveMinutesFor(loc.id),
    }]));
  }, [bigSeasDay, locations, driveMinutesFor]);
  const bigSeasEvKind = activeMapEvent?.kind ?? null;
  const bigSeasEvType = activeMapEvent?.eventType ?? null;
  const bigSeasEvPast = Boolean(activeMapEvent?.past);
  // The Ask picks' places, so their ordinary chips are never suppressed for a big-seas chip.
  const askPickNames = useMemo(
    () => new Set(labelSpots.filter((spot) => spot.askPick).map((spot) => spot.name)),
    [labelSpots],
  );
  const bigSeasChips = useMemo(() => {
    if (!bigSeasDay || !bigSeasRoster) return NO_BIG_SEAS_CHIPS;
    const items = bigSeasChipItems(
      bigSeasDay,
      bigSeasRoster,
      zoom,
      { kind: bigSeasEvKind, eventType: bigSeasEvType, past: bigSeasEvPast },
    );
    // The selected place KEEPS its big-seas chip (it is the button just pressed; unmounting it would
    // drop focus to <body>); only an Ask pick displaces one.
    return dropProtectedBigSeasChips(items, { askNames: askPickNames });
  }, [bigSeasDay, bigSeasRoster, zoom, bigSeasEvKind, bigSeasEvType, bigSeasEvPast, askPickNames]);
  /** Whether chips are drawn: the one condition the chip mounts and the legend key share. */
  const bigSeasShown = heatOffered && bigSeasChips.length > 0;

  return { askActive, askPickSpots, bigSeasChips, bigSeasDay, bigSeasSelection, bigSeasShown };
}