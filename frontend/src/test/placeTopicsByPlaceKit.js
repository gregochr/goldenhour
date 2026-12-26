/** The real case of the place filter: fresh snow on the fells and Cheviot, none on the coast of the same region. */
import { buildTopicIndex } from '../utils/windowFirstTopics.js';

const DATE = '2026-12-27';

export const SNOW_INDEX = buildTopicIndex([
  {
    type: 'SNOW_FRESH', label: 'Fresh snow', date: DATE, eventType: 'SUNRISE',
    regions: ['The Lake District', 'Northumberland & Tyneside'],
    locationNames: ['Blencathra', 'Helvellyn', 'Scafell Pike', 'Cheviot'],
  },
]);

export const SNOW_EVENT = {
  id: `solar:${DATE}:SUNRISE`,
  kind: 'solar',
  eventType: 'SUNRISE',
  date: DATE,
  label: 'Sunrise',
  time: '08:30',
  badges: [
    { type: 'SNOW_FRESH', label: 'Fresh snow', rarityRank: 1 },
    { type: 'METEOR', label: 'Meteor peak', rarityRank: 2 },
  ],
};

const place = (id, name, lat, lon, locationType) => ({
  id, name, lat, lon, locationType, regionName: 'Northumberland & Tyneside', tideType: [],
});

export const CHEVIOT = place(31, 'Cheviot', 55.48, -2.14, ['LANDSCAPE']);
export const LOW_HAUXLEY = place(32, 'Low Hauxley', 55.32, -1.56, ['SEASCAPE']);
