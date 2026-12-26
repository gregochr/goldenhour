/**
 * A briefing, its ratings and the places they are about, with a distinct marker in every field a Lite reader
 * must never be handed, and a walk that finds a marker anywhere in a published value. Shapes are the ones
 * `/api/briefing` and `/api/briefing/evaluate/scores` send. Data only: each suite declares its own mocks.
 */

export const TODAY = '2026-08-04';
export const NOON = new Date('2026-08-04T09:00:00Z');
export const REGION_NAME = 'Northumberland';

/** Every marker starts with this, and every marker is unique, so a failure names the field. */
const MARK = 'PRO-ONLY:';

/** One place's slot, carrying all four Pro slot fields. */
function slot(locationId, locationName, where) {
  return {
    locationId,
    locationName,
    solarEventTime: `${TODAY}T20:11:00`,
    claudeRating: 4,
    fierySkyPotential: `${MARK}${where}.fiery`,
    goldenHourPotential: `${MARK}${where}.golden`,
    claudeSummary: `${MARK}${where}.summary`,
    claudeHeadline: `${MARK}${where}.headline`,
  };
}

/** A window carrying every tide-at-the-light field, and a badge that keeps its words. */
function windowOf() {
  return {
    verdict: 'WORTH_IT',
    eventTime: `${TODAY}T20:11:00`,
    pick: {
      kind: 'BEST',
      regionName: REGION_NAME,
      headline: `${MARK}pick.headline`,
      detail: `${MARK}pick.detail`,
      averageRating: 4,
      locationName: `${MARK}pick.place`,
      locationId: 7,
    },
    tide: {
      state: 'MID',
      direction: 'FALLING',
      nearestType: 'HW',
      nearestTime: '19:28',
      range: '4.9 m',
      nearestOffset: `${MARK}tide.offset`,
      lightAlignment: `${MARK}tide.alignment`,
      nearestHeight: `${MARK}tide.height`,
      eventTime: `${MARK}tide.eventTime`,
    },
    badges: [
      { type: 'KING_TIDE', label: 'King tide', detail: `${MARK}king.detail`, eventTime: `${MARK}king.eventTime` },
      { type: 'SPRING_TIDE', label: 'Spring tide', detail: `${MARK}spring.detail`, eventTime: `${MARK}spring.eventTime` },
      { type: 'AURORA', label: 'Aurora', detail: 'Kp 6 tonight', eventTime: `${TODAY}T23:00:00` },
    ],
  };
}

/** A fresh briefing each call, so a test can tell the served object from a copy of it. */
export function markedBriefing(extra = {}) {
  return {
    generatedAt: `${TODAY}T08:00:00`,
    briefingVersion: 'v1',
    days: [{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{
          regionName: REGION_NAME,
          displayVerdict: 'WORTH_IT',
          verdict: 'GO',
          summary: 'clear at 2 of 2',
          scoredLocationCount: 1,
          slots: [slot(7, 'Bamburgh', 'regionSlot')],
        }],
        unregioned: [slot(9, 'Holy Island', 'unregionedSlot')],
        window: windowOf(),
      }],
    }, {
      // A day with no summaries: the strip must walk past it.
      date: '2026-08-05',
    }],
    bigSeas: [{
      date: TODAY,
      waveHeightM: 4.1,
      hwTime: `${TODAY}T19:28:00`,
      alignedEvent: `${MARK}seas.alignedEvent`,
      gapMinutes: `${MARK}seas.gapMinutes`,
      gapSide: `${MARK}seas.gapSide`,
      structures: [{ name: 'Seaham', hwTime: `${TODAY}T19:40:00`, aligned: `${MARK}seas.aligned` }],
    }],
    renderedEvents: [{ date: TODAY, targetType: 'SUNSET' }],
    ...extra,
  };
}

export function markedScores() {
  return [{
    locationId: 7,
    locationName: 'Bamburgh',
    regionName: REGION_NAME,
    date: TODAY,
    targetType: 'SUNSET',
    rating: 4,
    displayVerdict: 'WORTH_IT',
    fierySkyPotential: `${MARK}row.fiery`,
    goldenHourPotential: `${MARK}row.golden`,
    summary: `${MARK}row.summary`,
  }];
}

export const PLACES = [
  {
    id: 7, name: 'Bamburgh', lat: 55.6, lon: -1.7, regionName: REGION_NAME, locationType: ['SEASCAPE'],
  },
  {
    id: 9, name: 'Holy Island', lat: 55.67, lon: -1.8, regionName: REGION_NAME, locationType: ['SEASCAPE'],
  },
];

/** Every marker reachable from a value, through arrays, objects, Maps and Sets. */
export function markersIn(value, found = new Set(), seen = new Set()) {
  if (typeof value === 'string') {
    if (value.startsWith(MARK)) found.add(value.slice(MARK.length));
    return found;
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return found;
  seen.add(value);
  let children = Object.values(value);
  if (value instanceof Map) children = [...value.keys(), ...value.values()];
  else if (value instanceof Set) children = [...value];
  for (const child of children) markersIn(child, found, seen);
  return found;
}
