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
export function patchBriefing(b, { hotTopics = [], windows = {}, summaries = {}, quietDays = [], skies = SKY_PLAN, verdicts = {} } = {}) {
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
      // Illustrative skies (sky-symbols-plan.md SK2): each window's places take the plan's skies in turn, so a card's
      // sky row and clear line have something to show. A quiet day is clear, which is what its friendly line is for.
      // Opt-in. The two cards the sky symbols are about: a Poor morning that is clear, and a Maybe evening under high cloud.
      const forced = verdicts[`${dayIndex(b, d)}:${e.targetType}`];
      if (forced && !quietDays.includes(d.date)) {
        e.window = { ...e.window, verdict: forced.window, bestRating: forced.rating };
        for (const r of e.regions) {
          Object.assign(r, { verdict: forced.region, displayVerdict: forced.window, bestRating: forced.rating, meanRating: forced.rating });
          for (const s of r.slots) Object.assign(s, { verdict: forced.region, displayVerdict: forced.window, claudeRating: forced.rating, skyRating: forced.rating });
        }
      }
      const plan = quietDays.includes(d.date) ? QUIET_SKIES : skies[`${dayIndex(b, d)}:${e.targetType}`];
      if (plan) {
        let n = 0;
        for (const r of e.regions) {
          for (const s of r.slots) {
            s.sky = plan[n % plan.length];
            Object.assign(s, SKY_FIGURES[s.sky]);
            n += 1;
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

/** The day's position in the briefing (0 = the first day served), which is how the sky plan names a window. */
const dayIndex = (b, d) => b.days.indexOf(d);

/**
 * Illustrative skies by `dayIndex:TARGET` (the seed's own dates float with the backend's clock). Day 0 sunrise is a Poor
 * morning that is mostly clear (the friendly line), day 1 sunrise a Maybe under high cloud; the rest are a plain mix.
 * Nothing here is a forecast.
 */
export const SKY_PLAN = {
  '0:SUNRISE': ['CLEAR', 'CLEAR', 'CLEAR', 'MOSTLY_CLEAR', 'CLEAR', 'CLEAR'],
  '0:SUNSET': ['HIGH_CLOUD', 'HIGH_CLOUD', 'HIGH_CLOUD', 'MOSTLY_CLEAR', 'HIGH_CLOUD', 'PARTLY_CLOUDY'],
  '1:SUNRISE': ['HIGH_CLOUD', 'HIGH_CLOUD', 'HIGH_CLOUD', 'MOSTLY_CLEAR', 'HIGH_CLOUD', 'PARTLY_CLOUDY'],
  '1:SUNSET': ['PARTLY_CLOUDY', 'PARTLY_CLOUDY', 'CLOUDY', 'SHOWERS'],
  '2:SUNRISE': ['CLOUDY', 'OVERCAST', 'CLOUDY', 'RAIN'],
  '2:SUNSET': ['RAIN', 'CLOUDY', 'RAIN', 'DRIZZLE'],
  '3:SUNRISE': ['MIST', 'MIST', 'FOG', 'MIST'],
  '3:SUNSET': ['MOSTLY_CLEAR', 'CLEAR', 'MOSTLY_CLEAR', 'PARTLY_CLOUDY'],
};
/** The weather figures each illustrative sky stands for, so the place panel's bars agree with its header. */
const SKY_FIGURES = {
  CLEAR: { lowCloudPercent: 3, midCloudPercent: 0, highCloudPercent: 6, precipitationMm: 0, temperatureCelsius: 2.4, windSpeedMs: 3.1 },
  MOSTLY_CLEAR: { lowCloudPercent: 8, midCloudPercent: 5, highCloudPercent: 22, precipitationMm: 0, temperatureCelsius: 3.1, windSpeedMs: 3.6 },
  HIGH_CLOUD: { lowCloudPercent: 6, midCloudPercent: 12, highCloudPercent: 68, precipitationMm: 0, temperatureCelsius: 3.4, windSpeedMs: 3.9 },
  PARTLY_CLOUDY: { lowCloudPercent: 30, midCloudPercent: 22, highCloudPercent: 48, precipitationMm: 0, temperatureCelsius: 4.2, windSpeedMs: 4.8 },
  CLOUDY: { lowCloudPercent: 62, midCloudPercent: 48, highCloudPercent: 55, precipitationMm: 0, temperatureCelsius: 4.6, windSpeedMs: 5.2 },
  OVERCAST: { lowCloudPercent: 96, midCloudPercent: 80, highCloudPercent: 70, precipitationMm: 0, temperatureCelsius: 4.8, windSpeedMs: 5.6 },
  MIST: { lowCloudPercent: 40, midCloudPercent: 10, highCloudPercent: 20, precipitationMm: 0, temperatureCelsius: 2.0, windSpeedMs: 1.2 },
  FOG: { lowCloudPercent: 90, midCloudPercent: 10, highCloudPercent: 10, precipitationMm: 0, temperatureCelsius: 1.5, windSpeedMs: 0.8 },
  DRIZZLE: { lowCloudPercent: 85, midCloudPercent: 60, highCloudPercent: 40, precipitationMm: 0.3, temperatureCelsius: 5.0, windSpeedMs: 4.4 },
  SHOWERS: { lowCloudPercent: 55, midCloudPercent: 35, highCloudPercent: 30, precipitationMm: 0.8, temperatureCelsius: 5.4, windSpeedMs: 6.0 },
  RAIN: { lowCloudPercent: 95, midCloudPercent: 85, highCloudPercent: 60, precipitationMm: 2.6, temperatureCelsius: 5.2, windSpeedMs: 6.4 },
};

/** Opt-in (`verdicts: VERDICT_PLAN`): forces a Poor day-0 sunrise and a Maybe day-0 sunset, so only the shots that need them change. */
export const VERDICT_PLAN = {
  '0:SUNRISE': { window: 'STAND_DOWN', region: 'STANDDOWN', rating: 2 },
  '0:SUNSET': { window: 'MAYBE', region: 'GO', rating: 3 },
};

const QUIET_SKIES = ['CLEAR', 'CLEAR', 'MOSTLY_CLEAR', 'CLEAR'];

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
