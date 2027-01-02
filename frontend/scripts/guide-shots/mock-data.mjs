// Illustrative content for the guide's screenshots, layered over the seeded E2E backend's real responses.
// Nothing here is a forecast. capture.mjs intercepts the API and applies these.

// Day 0 is the backend's first served day: the seeded E2E backend builds every day from ForecastHorizon.today(clock), the UK
// civil date (E2eLocalFixtureSeeder), and the browser's fixed clock below is set on that same date, so a card reads "Today",
// "Tomorrow" and the weekday exactly as it would live. Every date in these mocks is a day offset from it.
const UK = 'Europe/London';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NBSP = ' ';

/** The UK civil date of an instant, as YYYY-MM-DD. */
const ukDate = (instant) => new Intl.DateTimeFormat('en-CA', { timeZone: UK }).format(instant);

/** The UTC instant at which the UK wall clock reads `hhmm` on `iso` (UTC in winter, one hour earlier in British Summer Time). */
function ukInstant(iso, hhmm) {
  const guess = new Date(`${iso}T${hhmm}:00Z`);
  const part = new Intl.DateTimeFormat('en-GB', { timeZone: UK, timeZoneName: 'longOffset' }).formatToParts(guess)
    .find((x) => x.type === 'timeZoneName').value; // "GMT" in winter, "GMT+01:00" in summer
  const m = /GMT([+-])(\d\d):(\d\d)/.exec(part);
  const minutes = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return new Date(guess.getTime() - minutes * 60000).toISOString();
}

/** Day 0: today's UK civil date. */
export const TODAY = ukDate(new Date());

/** YYYY-MM-DD for day `n` (0 = today). */
export const dayIso = (n) => {
  const [y, m, d] = TODAY.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const dayUtc = (n) => new Date(`${dayIso(n)}T12:00:00Z`);
/** The day of the month, no leading zero (29). */
export const dayNum = (n) => dayUtc(n).getUTCDate();
/** "29 Nov". */
export const dayShort = (n) => `${dayNum(n)} ${MONTHS[dayUtc(n).getUTCMonth()]}`;
/** The long weekday name ("Sunday"), which is what a card says for a day beyond tomorrow. */
export const dayWeekday = (n) => dayUtc(n).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
/** "SUN 29", the tide run's own day label. */
export const dayCaps = (n) => `${dayWeekday(n).slice(0, 3).toUpperCase()} ${dayNum(n)}`;
/** "Fri 11" with a non-breaking space, as the almanac's facts print it. */
export const dayDow = (n) => `${dayWeekday(n).slice(0, 3)}${NBSP}${dayNum(n)}`;

/** The browser clock for every shot: today at 06:30 UK, before a winter sunrise. */
export const NOW = ukInstant(TODAY, '06:30');
/** The clock for shots that say "Tonight": 11:00 UK today, so today's sunset is still to come. */
export const DAYTIME = ukInstant(TODAY, '11:00');

const HOME = { lat: 55.4129, lon: -1.7068 };

/** The Pro reader's settings with a home postcode saved. */
export function settingsWithHome(s, { hint = false } = {}) {
  return {
    ...s,
    homePostcode: 'AB1 2CD',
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
    label: 'Home · AB1 2CD',
    shortLabel: 'AB1 2CD',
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
 * (`${dayIso(0)}:SUNSET`) merges its fields into that window (its `tide` merges one level down).
 */
export function patchBriefing(b, { hotTopics = [], windows = {}, summaries = {}, quietDays = [], skies = SKY_PLAN, verdicts = {}, bestOn = null } = {}) {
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
            s.apparentTemperatureCelsius = Math.round((s.temperatureCelsius - 3) * 10) / 10;
            n += 1;
          }
        }
      }
      const w = windows[`${d.date}:${e.targetType}`];
      if (w) {
        const { tide, ...rest } = w;
        e.window = { ...e.window, ...rest, tide: { ...(e.window.tide || {}), ...(tide || {}) } };
      }
      // The seeded stack stamps a developer note on every region's gloss; a shot shows a plausible sentence in its place.
      for (const r of e.regions) {
        r.glossHeadline = r.regionName;
        r.glossDetail = e.targetType === 'SUNSET'
          ? 'Clear western horizon with high cloud overhead to catch the colour.'
          : 'Clear eastern horizon with thin high cloud, so the colour should build at first light.';
      }
      for (const r of e.regions) {
        for (const s of r.slots) {
          const text = summaries[s.locationName];
          if (text) s.claudeSummary = text;
        }
      }
    }
  }
  if (bestOn) moveBestPick(b, bestOn);
  return b;
}

/**
 * Moves the served Best bet onto the window `dayIndex:TARGET` (its best place), for a shot whose forced verdicts would
 * otherwise leave the "Best this week" frame on a Poor card.
 */
function moveBestPick(b, at) {
  for (const d of b.days) {
    for (const e of d.eventSummaries) {
      if (e.window.pick?.kind === 'BEST') e.window.pick = null;
      if (`${dayIndex(b, d)}:${e.targetType}` !== at) continue;
      const places = e.regions.flatMap((r) => r.slots.map((s) => ({ r, s })));
      const top = places.reduce((x, y) => (y.s.claudeRating > x.s.claudeRating ? y : x));
      e.window.pick = {
        kind: 'BEST', regionName: top.r.regionName, locationName: top.s.locationName, locationId: top.s.locationId,
        averageRating: top.s.claudeRating, headline: 'Colour should build', detail: 'Thin high cloud should catch the colour.',
      };
    }
  }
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
    level: 'MODERATE', hexColour: '#ff9900', description: 'Moderate storm — aurora possible from northern England', active: true, eligibleLocations: 6,
    darkSkyLocationCount: 6, clearLocationCount: 4, kp: null, forecastKp: 5, triggerType: 'forecast', ovationProbability: null,
    bzNanoTesla: null, updatedAt: `${TODAY}T10:55:00Z`, simulated: false, detectedAt: `${TODAY}T10:40:00Z`, gScale: 'G1',
    currentNightDate: TODAY, currentNightEndsAt: `${dayIso(1)}T06:45:00Z`,
  };
}

export function auroraLocations() {
  const at = (id, name, lat, lon, stars) => ({ location: { id, name, lat, lon }, stars });
  return [at(4, 'Cheviot Edge', 55.478, -2.145, 4), at(5, 'Simonside Ridge', 55.33, -2.15, 3), at(6, 'Housesteads Crags', 55.01, -2.33, 3)];
}

/** One stored aurora night's rows, for the same three places (`GET /api/aurora/forecast/results`). */
export function auroraResults(day = 0) {
  return auroraLocations().map(({ location, stars }) => ({
    locationId: location.id, locationName: location.name, lat: location.lat, lon: location.lon, bortleClass: 3, stars,
    summary: 'Clear northern horizon in a dark sky.', detail: null, triaged: false, triageReason: null,
    alertLevel: 'MODERATE', maxKp: 5, nightStart: `${dayIso(day)}T17:30:00`, nightEnd: `${dayIso(day + 1)}T06:45:00`,
  }));
}

/** The forecast viewline behind the banner's small map (`GET /api/aurora/viewline/forecast`). */
export function auroraViewline() {
  const points = [-11, -8, -5, -2, 1, 3].map((longitude, i) => ({ longitude, latitude: [54.6, 54.3, 54.0, 54.1, 54.4, 54.7][i] }));
  return {
    points, summary: 'Visible as far south as northern England', southernmostLatitude: 54, forecastTime: `${TODAY}T22:00:00Z`,
    active: true, isForecast: true, kp: 5, asOf: `${TODAY}T10:55:00Z`,
  };
}

// ---- the seeded ratings move with the date (E2eLocalFixtureSeeder rotates them), so a shot that must show a given
// best place sets that window's stars itself, in every payload the screen reads, and every seeded developer sentence
// is replaced with one that agrees with its rating. ----
const SEEDED = /Seeded E2E fixture|Not a forecast|Fixed text so a pick exists/;

/** A plausible write-up for a star rating. */
const WRITE_UP = {
  5: 'Clear horizon with thin high cloud, so the colour should build well.',
  4: 'Good high cloud and a mostly clear horizon, so colour looks likely.',
  3: 'Some broken cloud could catch the colour, though it may stay muted.',
  2: 'Cloud may sit across the horizon, so colour looks limited.',
  1: 'Thick cloud looks likely to keep the sky flat.',
};
const HEADLINE = { 5: 'Colour should build', 4: 'Good high cloud', 3: 'Broken cloud', 2: 'Cloud on the horizon', 1: 'Flat, thick cloud' };

const say = (table, text, stars) => (typeof text === 'string' && SEEDED.test(text) ? table[stars] || table[3] : text);
const displayOf = (stars) => (stars >= 4 ? 'WORTH_IT' : stars === 3 ? 'MAYBE' : 'STAND_DOWN');
const regionVerdictOf = (stars) => (stars >= 4 ? 'GO' : stars === 3 ? 'MARGINAL' : 'STANDDOWN');

/** The star a window's override gives a place, or null where the window is not overridden. */
const forcedStar = (force, date, type, name) => force?.[`${date}:${type}`]?.[name] ?? null;

/** `/forecast` and `/briefing/evaluate/scores` rows: forced stars, then readable summaries. */
export function patchRows(rows, force) {
  return rows.map((r) => {
    const star = forcedStar(force, r.date || r.targetDate, r.targetType, r.locationName);
    const stars = star ?? r.rating;
    return {
      ...r,
      ...(star != null && { rating: star, displayVerdict: displayOf(star), fierySkyPotential: star * 15, goldenHourPotential: star * 16 }),
      summary: say(WRITE_UP, r.summary, stars),
      headline: say(HEADLINE, r.headline, stars),
    };
  });
}

/** Applies forced stars to a served briefing's slots, regions, windows and picks, and clears seeded developer text. */
export function patchBriefingRatings(b, force) {
  for (const d of b.days) {
    for (const e of d.eventSummaries) {
      const forced = force?.[`${d.date}:${e.targetType}`];
      let best = null;
      for (const r of e.regions) {
        const stars = [];
        for (const s of r.slots) {
          const star = forced?.[s.locationName];
          if (star != null) Object.assign(s, { claudeRating: star, skyRating: star, displayVerdict: displayOf(star), verdict: regionVerdictOf(star) });
          s.claudeSummary = say(WRITE_UP, s.claudeSummary, s.claudeRating);
          s.claudeHeadline = say(HEADLINE, s.claudeHeadline, s.claudeRating);
          if (s.claudeRating != null) stars.push([s.claudeRating, s]);
        }
        if (forced && stars.length) {
          const max = Math.max(...stars.map(([n]) => n));
          const mean = stars.reduce((a, [n]) => a + n, 0) / stars.length;
          Object.assign(r, {
            bestRating: max, meanRating: Math.round(mean * 10) / 10, displayVerdict: displayOf(Math.round(mean)),
            verdict: regionVerdictOf(Math.round(mean)), verdictLabel: null, worthItCount: stars.filter(([n]) => n >= 4).length,
          });
          const top = stars.find(([n]) => n === max)[1];
          if (!best || mean > best.mean) best = { mean, region: r, top, max };
        }
      }
      const w = e.window;
      if (best && w) {
        Object.assign(w, {
          bestRating: best.max, verdict: displayOf(best.max), worthItCount: best.region.worthItCount,
          placeCount: best.region.slots.length,
          pick: w.pick && {
            ...w.pick, regionName: best.region.regionName, locationName: best.top.locationName, locationId: best.top.locationId,
            averageRating: best.mean,
          },
        });
      }
      const bestStar = w?.bestRating ?? 3;
      if (w?.pick) {
        w.pick.headline = say(WRITE_UP, w.pick.headline, bestStar);
        w.pick.detail = say(WRITE_UP, w.pick.detail, bestStar);
      }
    }
  }
  return b;
}

// ---- the served nights (`GET /api/nights`) behind This week's night cards and the Night map ----
/** The dark-sky places of the night pictures, best first, with their stars. */
const DARK_SKY_PLACES = [
  [4, 'Cheviot Edge', 55.478, -2.145, 4], [5, 'Simonside Ridge', 55.33, -2.15, 4], [6, 'Housesteads Crags', 55.01, -2.33, 4],
  [18, 'Cautley Spout', 54.38, -2.52, 3], [16, 'Buckden Pike', 54.206, -2.061, 3], [7, 'Blencathra', 54.643, -3.05, 2],
  [12, 'Kentmere Pike', 54.38, -2.85, 2],
];
const DARK_ORDER = DARK_SKY_PLACES.map(([id]) => id);

/** `GET /api/locations` with a sky-darkness class on the dark-sky places (the seed carries none). */
export const darkSkyRoster = (locations) => locations.map((l) => (DARK_ORDER.includes(l.id) ? { ...l, bortleClass: 3 } : l));

/** `GET /api/astro/conditions`: the same illustrative rows for whichever night is asked. */
export function darkSkyRows(day = 0) {
  return DARK_SKY_PLACES.map(([locationId, locationName, lat, lon, stars]) => ({
    locationId, locationName, lat, lon, bortleClass: 3, stars, summary: 'Clear and dark, with the moon low.',
    cloudExplanation: 'Little cloud forecast.', visibilityExplanation: 'Good visibility.', moonExplanation: 'A thin moon, set early.',
    forecastDate: dayIso(day), moonPhase: 'Waning crescent', moonIlluminationPct: 14,
    nightStart: `${dayIso(day)}T18:00:00`, nightEnd: `${dayIso(day + 1)}T06:45:00`,
  }));
}

const best = (locationId, name, rating) => ({ locationId, name, rating });
const blockOf = (top, verdict, order) => ({ scored: true, verdict, best: top, byTier: {}, order });
const darkBlock = (name, rating, verdict) => blockOf(
  best(DARK_SKY_PLACES.find(([, n]) => n === name)[0], name, rating), verdict, DARK_ORDER,
);

/** Night 0 is a dark-sky night worth it, night 1 has an aurora, night 3 a meteor shower. All made up. */
export function patchNights(n) {
  const nights = n.nights.map((night, i) => {
    if (i === 0) return { ...night, darkSky: darkBlock('Cheviot Edge', 4, 'WORTH_IT') };
    if (i === 1) {
      return {
        ...night, nightEvent: { kind: 'AURORA', label: 'Aurora', topicId: `AURORA:${night.date}` },
        darkSky: darkBlock('Simonside Ridge', 3, 'MAYBE'),
        aurora: { ...blockOf(best(4, 'Cheviot Edge', 4), 'WORTH_IT', [4, 5, 6]), cloudAssumed: false },
      };
    }
    if (i === 3) {
      return {
        ...night, nightEvent: { kind: 'METEOR', label: 'Meteors', topicId: `METEOR:${night.date}` },
        darkSky: darkBlock('Simonside Ridge', 4, 'WORTH_IT'),
      };
    }
    return night;
  });
  return { ...n, nights };
}
