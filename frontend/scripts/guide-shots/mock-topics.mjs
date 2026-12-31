import { dayIso, dayCaps } from './mock-data.mjs';

// Illustrative hot topics and tide fields (a king tide run over today and tomorrow, a supermoon today, and mist in two Dales
// places today; the king tide and the mist each mark their own places on the map; every date is a day
// offset from the backend's first served day, see mock-data.mjs).
// Shapes follow the backend's HotTopic and TideRunDay records, with the served `family` and `night` (`TopicFamilies`).

const COAST = ['Bamburgh Beach', 'Craster Rocks', 'Druridge Bay'];

function kingTideDay(date, dayNumber, peak) {
  return {
    type: 'KING_TIDE', label: 'King tide', detail: 'Biggest tides of the year, 4.4 m range at Bamburgh Beach', date, priority: 2,
    filterAction: 'KING_TIDE', regions: ['Northumberland Coast'],
    description: "The year's biggest tides: the sea reaches further up the shore and drains further away.",
    eventType: 'SUNSET', eventTime: '15:42', locationNames: COAST,
    glance: { value: peak ? 'HW 15:42 · 4.4 m' : 'HW 16:31 · 4.3 m', badge: peak ? 'PEAK' : null, weather: false },
    tideRun: {
      runLabel: 'KING RUN', dayNumber, dayCount: 2, dayLabel: dayCaps(dayNumber - 1),
      locationName: 'Bamburgh Beach', range: '4.4 m', rangeAnomaly: '+0.6', highWater: '5.0 m',
      sunrise: '08:00', sunset: '15:42',
      tides: [{ type: 'HW', time: '03:51' }, { type: 'LW', time: '09:58' }, { type: 'HW', time: '15:42' }, { type: 'LW', time: '22:09' }],
      verdict: 'HW 15:42 · at sunset', aligned: true, alignedEvent: 'sunset', peak, runStart: dayIso(0), runEnd: dayIso(1),
    },
  };
}

function supermoonDay(date) {
  return {
    type: 'SUPERMOON', label: 'Supermoon', detail: 'The full moon at its closest, rising at 15:29', date, priority: 3,
    filterAction: null, regions: [], description: 'A larger, brighter full moon rising as the sun sets.',
    eventType: 'SUNSET', eventTime: '15:29', locationNames: null, night: true,
    glance: { value: 'rise 15:29', badge: null, weather: false },
  };
}

/** A second place-marking topic, so the map shows two sets of symbols: mist in two Yorkshire Dales places on today's sunset. */
function mistDay(date) {
  return {
    type: 'MIST', label: 'Mist', detail: 'Mist lying in the valleys at sunset', date, priority: 3,
    filterAction: null, regions: ['Yorkshire Dales'],
    description: 'Mist lying low in the valleys, with the tops clear above it.',
    eventType: 'SUNSET', eventTime: '15:42', locationNames: ['Ingleborough', 'Malham Cove'], family: 'MIST', familyLabel: 'Mist',
    glance: { value: 'valley mist', badge: null, weather: true, inFamily: 'dusk likely, 2 sites' },
  };
}

/** Valley mist and snow on the tops on one window, so the map's two topic buttons have places to mark. */
export function mapTopics(date, eventType) {
  const at = (type, label, value, locationNames) => ({
    type, label, detail: value, date, priority: 3, filterAction: null, regions: [], description: label, eventType,
    eventTime: eventType === 'SUNRISE' ? '08:34' : '15:42', locationNames, family: type === 'MIST' ? 'MIST' : 'SNOW',
    familyLabel: type === 'MIST' ? 'Mist' : 'Snow', glance: { value, badge: null, weather: true },
  });
  return [
    at('MIST', 'Mist', 'valley mist', ['Ingleborough', 'Malham Cove']),
    at('SNOW_TOPS', 'Snow on the tops', 'on the tops', ['Coniston Old Man', 'Blencathra']),
  ];
}

/** Extra day topics for the This week picture: sea mist shares the mist lane, and the rest fill the day past three lanes. */
export function moreTopics(date) {
  const day = (type, label, value, extra = {}) => ({
    type, label, detail: value, date, priority: 4, filterAction: null, regions: [], description: label,
    eventType: 'SUNSET', eventTime: '15:42', locationNames: null, glance: { value, badge: null, weather: true }, ...extra,
  });
  return [
    day('SEA_MIST', 'Sea mist', 'sea mist at dusk', {
      family: 'MIST', familyLabel: 'Mist', glance: { value: 'sea mist', badge: null, weather: true, inFamily: 'sea mist at dusk, 1 site' },
    }),
    day('SNOW_TOPS', 'Snow on the tops', 'on the tops', {
      family: 'SNOW', familyLabel: 'Snow', glance: { value: 'on the tops', badge: null, weather: true, inFamily: 'tops: Helvellyn' },
    }),
    day('DUST', 'Dust', 'Saharan dust'),
    day('INVERSION', 'Inversion', 'cloud below the tops'),
  ];
}

export function nightTopics(M) {
  const night = (type, label, detail, day, extra = {}) => ({
    type, label, detail, date: M.dayIso(day), priority: 3, filterAction: null, regions: [], description: detail,
    eventType: 'NIGHT', eventTime: null, night: true, facts: [], ...extra,
  });
  return [
    night('AURORA', 'Aurora', 'Kp 5 forecast, visible from northern England', 1, { glance: { value: 'Kp 5' } }),
    night('METEOR', 'Meteor shower', 'Quadrantids peak, a dark moon', 3, {
      showerName: 'Quadrantids', glance: { value: '~80 at peak' },
    }),
  ];
}

export function hotTopics() {
  return [kingTideDay(dayIso(0), 1, true), kingTideDay(dayIso(1), 2, false), supermoonDay(dayIso(0)), mistDay(dayIso(0))];
}

/** Window edits: today's sunset reads high water on the light and is the Best bet (tomorrow's sunrise carries no pick). */
export const WINDOWS = {
  [`${dayIso(0)}:SUNSET`]: {
    tide: {
      lightAlignment: 'HW', nearestType: 'HW', nearestTime: '15:42', nearestOffset: 'at sunset', nearestHeight: '5.0 m',
      eventTime: '15:42', locationName: 'Bamburgh Beach',
    },
    pick: {
      kind: 'BEST', regionName: 'Lake District', headline: 'Broken high cloud over the fells',
      detail: 'Thin cloud should catch the colour for a few minutes after sunset.', averageRating: 4.5, locationName: 'Coniston Old Man', locationId: 11,
    },
  },
  [`${dayIso(1)}:SUNRISE`]: { pick: null },
};

/** Tomorrow's tide: high water 00:00 and 12:25, low water 06:10 and 18:35, the sunset at half tide on the way down, sampled hourly-ish as the served curve (0..1). */
export function tomorrowTide() {
  const ext = [[-6.25, 0], [0.0, 1], [6.167, 0], [12.417, 1], [18.583, 0], [24.83, 1]];
  const level = (h) => {
    for (let i = 0; i < ext.length - 1; i += 1) {
      const [t0, v0] = ext[i]; const [t1, v1] = ext[i + 1];
      if (h >= t0 && h <= t1) return v0 + (v1 - v0) * (0.5 - 0.5 * Math.cos((Math.PI * (h - t0)) / (t1 - t0)));
    }
    return 0.5;
  };
  const curve = Array.from({ length: 49 }, (_, i) => Number(level(i / 2).toFixed(3)));
  const at = 15 + 41 / 60;
  return {
    locationName: 'Bamburgh Beach', state: 'MID', direction: 'FALLING', range: '4.4 m', rangeAnomaly: '0.1 m above an average tide',
    heightAtWindow: '0.2 m', curve, windowPosition: at / 24, windowLevel: Number(level(at).toFixed(3)),
    sunrisePosition: (8 + 1 / 60) / 24, sunsetPosition: at / 24,
    extremes: [['HW', 0.0, '00:00'], ['LW', 6.167, '06:10'], ['HW', 12.417, '12:25'], ['LW', 18.583, '18:35']].map(([kind, h, time]) => ({ kind, position: h / 24, time })),
  };
}
