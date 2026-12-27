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

/** Adds MIST and SNOW_FRESH to every sunrise and sunset the briefing serves. */
export async function injectTopics(page) {
  await page.route(/\/api\/briefing(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const topics = [];
    for (const day of json.days) {
      for (const eventType of ['SUNRISE', 'SUNSET']) {
        topics.push(topic('MIST', 'Mist', day.date, eventType, MIST_PLACES));
        topics.push(topic('SNOW_FRESH', 'Fresh snow', day.date, eventType, SNOW_PLACES));
      }
    }
    await route.fulfill({ response: res, json: { ...json, hotTopics: topics } });
  });
}
