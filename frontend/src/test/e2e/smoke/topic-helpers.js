/**
 * Two place-marking hot topics added to the served briefing, for specs that need topic chips on the map. The seeded
 * fixture serves none of its own that a spec can count on: the real topics follow the calendar, so which chips a window
 * carries depends on the day the run starts.
 */
const REGIONS = ['Northumberland Coast', 'Lake District', 'Yorkshire Dales'];
const MIST_PLACES = ['Blencathra', 'Haweswater', 'Cheviot Edge'];
const SNOW_PLACES = ['Blencathra', 'Coniston Old Man', 'Ingleborough'];

/** A served place-marking topic on one window. */
function topic(type, label, date, eventType, locationNames) {
  return {
    type, label, date, eventType, regions: REGIONS, locationNames, priority: 3, filterAction: null,
    description: label, glance: { value: null, badge: null, weather: false },
  };
}

/** Adds MIST and SNOW_FRESH to every sunrise and sunset the briefing serves: the Mist and Snow chips. */
export async function injectTopics(page) {
  await page.route(/\/api\/briefing(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const topics = [];
    for (const day of json.days) {
      for (const eventType of ['SUNRISE', 'SUNSET']) {
        topics.push({ ...topic('MIST', 'Mist', day.date, eventType, MIST_PLACES), family: 'MIST', familyLabel: 'Mist' });
        topics.push({
          ...topic('SNOW_FRESH', 'Fresh snow', day.date, eventType, SNOW_PLACES), family: 'SNOW', familyLabel: 'Snow',
        });
      }
    }
    await route.fulfill({ response: res, json: { ...json, hotTopics: topics } });
  });
}

/**
 * A two-snow, two-mist day in the served shape (`family`, `familyLabel`) on every sunrise and sunset: one Snow chip and
 * one Mist chip. The two snows share a place, and the two mists do not.
 */
const FAMILY_TOPICS = [
  ['SNOW_FRESH', 'Fresh snow', 'SNOW', 'Snow', ['Blencathra', 'Coniston Old Man']],
  ['SNOW_TOPS', 'Snow on the tops', 'SNOW', 'Snow', ['Coniston Old Man', 'Ingleborough']],
  ['MIST', 'Mist', 'MIST', 'Mist', ['Haweswater']],
  ['SEA_MIST', 'Sea mist', 'MIST', 'Mist', ['Cheviot Edge']],
];

/** Adds the two-snow, two-mist day to every sunrise and sunset the briefing serves. */
export async function injectFamilyTopics(page) {
  await page.route(/\/api\/briefing(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const topics = [];
    for (const day of json.days) {
      for (const eventType of ['SUNRISE', 'SUNSET']) {
        for (const [type, label, family, familyLabel, places] of FAMILY_TOPICS) {
          topics.push({ ...topic(type, label, day.date, eventType, places), family, familyLabel });
        }
      }
    }
    await route.fulfill({ response: res, json: { ...json, hotTopics: topics } });
  });
}
