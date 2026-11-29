// Illustrative content for the guide's screenshots, layered over the seeded E2E backend's real responses.
// Nothing here is a forecast. capture.mjs intercepts the API and applies these.

/** The browser clock for every shot: Sunday 29 November 2026, 06:30, before sunrise (UK = UTC in winter). */
export const NOW = '2026-11-29T06:30:00Z';
export const TODAY = '2026-11-29';

const HOME = { lat: 55.4129, lon: -1.7068 };

/** The Pro reader's settings with a home postcode saved. */
export function settingsWithHome(s, { hint = false } = {}) {
  return {
    ...s,
    homePostcode: 'NE66 1AA',
    homeLatitude: HOME.lat,
    homeLongitude: HOME.lon,
    homePlaceName: null,
    localRadiusMiles: 25,
    postcodePromptDue: false,
    placesHintDue: hint,
  };
}

/** Today's light at home (the masthead's rule and time row). */
export function light() {
  const t = (h, m) => ((h * 60 + m) / 1440) * 100;
  return {
    label: 'Home · NE66 1AA',
    shortLabel: 'NE66 1AA',
    civilDawn: '07:22',
    sunrise: '08:06',
    sunset: '15:43',
    civilDusk: '16:27',
    stops: [
      ['NIGHT_START', 0], ['NAUTICAL_DAWN', t(6, 36)], ['CIVIL_DAWN', t(7, 22)], ['SUNRISE', t(8, 6)],
      ['GOLDEN_MORNING_END', t(9, 13)], ['SOLAR_NOON', t(11, 55)], ['GOLDEN_EVENING_START', t(14, 40)],
      ['SUNSET', t(15, 43)], ['CIVIL_DUSK', t(16, 27)], ['NAUTICAL_DUSK', t(17, 15)], ['NIGHT_END', 100],
    ].map(([key, position]) => ({ key, position })),
  };
}

/** The bookmarks: Craster Rocks, Druridge Bay and Bamburgh Beach, plus any watched date keys. */
export function favourites({ dates = [] } = {}) {
  const at = '2026-11-20T09:00:00Z';
  return {
    places: [2, 3, 1].map((locationId) => ({ locationId, createdAt: at })),
    areas: [],
    locationIds: [2, 3, 1],
    dates: dates.map((key) => ({ key, createdAt: at })),
  };
}

/** Every event of the four days, as the server's renderedEvents lists them. */
export function renderedEventsFromNow(b) {
  const out = [];
  for (const d of b.days.slice(0, 4)) {
    for (const e of d.eventSummaries) {
      out.push({ date: d.date, targetType: e.targetType });
    }
  }
  return out;
}

/**
 * Edits the served briefing: today's sunset becomes a rendered window, and each `windows` entry
 * ("2026-11-29:SUNSET") merges its fields into that window (its `tide` merges one level down).
 */
export function patchBriefing(b, { hotTopics = [], windows = {}, summaries = {}, quietDays = [] } = {}) {
  // Four days (today and three more), as the screen draws a week: the seed carries a fifth.
  b.days = b.days.slice(0, 4);
  b.renderedEvents = renderedEventsFromNow(b);
  b.hotTopics = hotTopics;
  for (const d of b.days) {
    for (const e of d.eventSummaries) {
      if (quietDays.includes(d.date)) {
        // A day with nothing worth a trip: every figure served as 2 stars, every verdict Stand down.
        e.window = { ...e.window, verdict: 'STAND_DOWN', bestRating: 2 };
        for (const r of e.regions) {
          Object.assign(r, { verdict: 'STANDDOWN', displayVerdict: 'STAND_DOWN', bestRating: 2, meanRating: 2.0 });
          for (const s of r.slots) {
            Object.assign(s, { verdict: 'STANDDOWN', displayVerdict: 'STAND_DOWN', claudeRating: 2, skyRating: 2 });
          }
        }
      }
      const w = windows[`${d.date}:${e.targetType}`];
      if (w) {
        const { tide, ...rest } = w;
        e.window = { ...e.window, ...rest, tide: { ...(e.window.tide || {}), ...(tide || {}) } };
      }
      for (const r of e.regions) {
        for (const s of r.slots) {
          const text = summaries[s.locationName];
          if (text) s.claudeSummary = text;
        }
      }
    }
  }
  return b;
}

/** Written summaries for the place panel (the seeded fixture's own say "Not a forecast"). */
export const SUMMARIES = {
  'Craster Rocks': 'Clear horizon at first light with thin high cloud, so the colour should build.',
  'Coniston Old Man': 'Broken high cloud over the fells should catch colour for a few minutes after sunset, though rain arriving from the west may cut it short. Worth it only if you are already nearby.',
};

// ---- an aurora alert (Moderate, Kp 5) with Cheviot Edge the best rated dark-sky site ----
export function auroraStatus() {
  return {
    level: 'MODERATE', hexColour: '#ffcc00', description: 'Moderate activity', active: true, eligibleLocations: 6,
    darkSkyLocationCount: 6, clearLocationCount: 4, kp: null, forecastKp: 5, triggerType: 'forecast', ovationProbability: null,
    bzNanoTesla: null, updatedAt: '2026-11-29T10:55:00Z', simulated: false, detectedAt: '2026-11-29T10:40:00Z', gScale: null,
    currentNightDate: '2026-11-29', currentNightEndsAt: '2026-11-30T06:45:00Z',
  };
}

export function auroraLocations() {
  const at = (id, name, lat, lon, stars) => ({ location: { id, name, lat, lon }, stars });
  return [at(4, 'Cheviot Edge', 55.478, -2.145, 4), at(5, 'Simonside Ridge', 55.33, -2.15, 3), at(6, 'Housesteads Crags', 55.01, -2.33, 3)];
}
