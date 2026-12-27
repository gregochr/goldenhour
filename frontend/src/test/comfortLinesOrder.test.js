import { describe, it, expect } from 'vitest';
import { comfortLines } from '../utils/hourlyComfort.js';

/** The four sentences and their order, from a summary written out by hand. */

const range = (min, max) => ({ min, max });
const SUMMARY = {
  temperature: range(6, 12),
  feelsLike: range(3, 9),
  wind: { speedMps: 5, directionDeg: 225, time: '14:00', readings: 3 },
  rain: { percent: 40, time: '09:00', readings: 3 },
  from: '07:00',
  to: '17:00',
};

describe('comfortLines — the whole list', () => {
  it('is temperature, wind, rain and hours', () => {
    expect(comfortLines(SUMMARY)).toEqual([
      '6 to 12°C, feels like 3 to 9°C.',
      'Wind up to 11.2 mph SW at 14:00.',
      'Rain chance up to 40% at 09:00.',
      'Daylight hours 07:00 to 17:00.',
    ]);
  });

  it('leaves out each sentence with nothing to say, keeping the others in order', () => {
    expect(comfortLines({ ...SUMMARY, temperature: null, wind: null })).toEqual([
      'Feels like 3 to 9°C.', 'Rain chance up to 40% at 09:00.', 'Daylight hours 07:00 to 17:00.',
    ]);
    expect(comfortLines({
      ...SUMMARY, temperature: null, feelsLike: null, rain: null, from: null,
    })).toEqual(['Wind up to 11.2 mph SW at 14:00.']);
    expect(comfortLines({ hours: 1 })).toEqual([]);
  });
});
