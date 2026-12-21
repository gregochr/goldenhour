import { seen } from './appMapHandoffsMocks.jsx';
import { getSubRegions } from '../api/subRegionApi.js';
import { getNlcSighting } from '../api/nlcApi.js';
import { getAuroraNights, getAuroraStatus, getAuroraAlert } from '../api/auroraApi.js';
import { getTodaysLight } from '../api/lightApi.js';
import { getSettings, getReach } from '../api/settingsApi.js';
import { fetchForecasts, fetchLocations } from '../api/forecastApi.js';

/**
 * The fixtures and the priming for `AppMapHandoffs.test.jsx` (shell-app-split-plan.md, step A8): what the mocked API
 * modules answer, and the doors, spots and picks the suite presses. The module stand-ins are in
 * `appMapHandoffsMocks.jsx`.
 */

export { seen };

/** 11:00 UK on 14 August; the sun sets at 20:37 UK, so the next event is today's sunset. */
export const MIDDAY = '2026-08-14T10:00:00Z';
/** 02:00 UK on 14 August: the night in progress began on the 13th. */
export const SMALL_HOURS = '2026-08-14T01:00:00Z';

export const BAMBURGH = {
  id: 7, name: 'Bamburgh', lat: 55.608, lon: -1.719, region: { name: 'Northumberland' }, enabled: true,
  locationType: ['SEASCAPE'], tideType: ['HIGH'], solarEventType: ['SUNRISE', 'SUNSET'], bortleClass: 4,
};

/** What every forecast row for Bamburgh shares. */
const BAMBURGH_ROW = {
  locationName: 'Bamburgh', locationLat: '55.608', locationLon: '-1.719', forecastRunAt: '2026-01-01T06:00:00', rating: 3,
};
const forecastRow = (date, targetType, sunset) => ({
  ...BAMBURGH_ROW, targetDate: date, targetType, solarEventTime: `${date}T${sunset}`,
});
export const COLOUR_FORECASTS = [
  forecastRow('2026-08-13', 'SUNSET', '19:39:00'),
  forecastRow('2026-08-14', 'SUNRISE', '04:30:00'),
  forecastRow('2026-08-14', 'SUNSET', '19:37:00'),
  forecastRow('2026-08-15', 'SUNSET', '19:35:00'),
];

/** A real STRONG alert whose night began on the 13th. */
export const REAL_STRONG = {
  active: true, level: 'STRONG', kpIndex: 7, currentNightDate: '2026-08-13',
  currentNightEndsAt: '2026-08-14T04:00:00Z', simulated: false,
};

/** A door from the Plan card for Bamburgh's sunset on the 15th, carrying the Plan's own lens. */
export const PLAN_DOOR = {
  date: '2026-08-15', targetType: 'SUNSET', region: 'Northumberland', minRating: 4, limitMinutes: 90,
  locationName: 'Bamburgh',
};
/** A location sheet's identity, as the callout builds it. */
export const SPOT = {
  id: 7, name: 'Bamburgh', regionName: 'Northumberland', inPlan: true, date: '2026-08-14', targetType: 'SUNSET',
};
export const FIND_PICK = { kind: 'location', id: 7, name: 'Bamburgh' };
/** A `location` trigger as the shell hands it to the door. */
export const LOCATION_TRIGGER = {
  kind: 'location', locationName: 'Bamburgh', date: '2026-08-15', eventType: 'SUNSET',
};

/** Answers every API the app asks for at start-up with an empty reader's answer (Bamburgh the one location). */
export const primeApis = () => {
  getSubRegions.mockResolvedValue(null);
  getNlcSighting.mockResolvedValue(null);
  getAuroraAlert.mockResolvedValue(null);
  getAuroraNights.mockResolvedValue({ nights: [], currentNightEndsAt: null });
  getTodaysLight.mockResolvedValue(null);
  getReach.mockResolvedValue({});
  getSettings.mockResolvedValue({ role: 'PRO_USER' });
  fetchLocations.mockResolvedValue([BAMBURGH]);
};

/** Serves the forecast rows and the aurora status a mount is about to read. */
export const serve = (rows, status) => {
  fetchForecasts.mockResolvedValue(rows);
  getAuroraStatus.mockResolvedValue(status);
};
