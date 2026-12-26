// The places, heat-strip cards and briefing context shared by the two real-chain Ask suites (AskMapLinkage and
// AskPeekChain); AskPeekPlanChain takes the first two places. The mocks are `askChainMocks.jsx`'s.
import {
  briefing, ROSEBERRY, SALTBURN, WHITBY,
} from './askFixtures.js';

export const TODAY = '2026-10-05';
export const TOMORROW = '2026-10-06';
export const REGION = 'North York Moors & Coast';

const loc = (id, name, { lat, lon }, forecasts, regionName = REGION) => ({
  id,
  name,
  lat,
  lon,
  regionName,
  bortleClass: 4,
  locationType: ['SEASCAPE'],
  forecastsByDate: new Map(Object.entries(forecasts)),
});
const sun = (date, kind, rating) => ({
  [kind]: {
    rating,
    solarEventTime: `${date}T${kind === 'sunset' ? '17:41' : '05:58'}:00`,
    fierySkyPotential: 70,
    goldenHourPotential: 60,
  },
});
export const LOCATIONS = [
  loc(WHITBY, 'Whitby', { lat: 54.49, lon: -0.61 }, {
    [TODAY]: sun(TODAY, 'sunset', 5), [TOMORROW]: sun(TOMORROW, 'sunrise', 4),
  }),
  loc(SALTBURN, 'Saltburn', { lat: 54.58, lon: -0.97 }, { [TODAY]: sun(TODAY, 'sunset', 4) }),
  // A second region, so that planning from the first is a real narrowing.
  loc(ROSEBERRY, 'Roseberry Topping', { lat: 54.5, lon: -1.19 }, { [TODAY]: sun(TODAY, 'sunset', 3) }, 'Teesside'),
];
const HEAT_SPOTS = LOCATIONS.map((l) => ({
  id: l.id, name: l.name, lat: l.lat, lng: l.lon, regionName: l.regionName, rid: l.regionName, bortleClass: 4, scores: [5],
}));
const CARDS = [
  {
    key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '17:41', bestRating: 5, confidence: 'high', badges: [],
  },
  {
    key: `${TOMORROW}:SUNRISE`, date: TOMORROW, targetType: 'SUNRISE', label: 'Tomorrow sunrise', time: '05:58', bestRating: 4, confidence: 'high', badges: [],
  },
];

/** The briefing provider's value as the pane reads it. */
export function context(over = {}) {
  return {
    heatSpots: HEAT_SPOTS,
    heatPointSets: new Map([[`${TODAY}:SUNSET`, []], [`${TOMORROW}:SUNRISE`, []]]),
    heatStripCards: CARDS,
    reachById: new Map([[WHITBY, { driveMinutes: 95, distanceMiles: 60 }]]),
    effectiveReachById: new Map(),
    homePlace: null,
    todayStr: TODAY,
    origin: null,
    scoreRows: [],
    scoresLoaded: true,
    briefing: briefing(),
    regions: [{ id: 5, name: REGION, enabled: true }],
    isPro: true,
    ...over,
  };
}
