import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The rest line's tables are module constants, so every test here loads the module fresh: a table is only proved by
 * a run that reads it after loading.
 */

let mod;

beforeEach(async () => {
  vi.resetModules();
  mod = await import('../utils/restLine.js');
});

describe('the sky groups', () => {
  it('put each served sky in its group', () => {
    expect(mod.REST_SKY_GROUP).toEqual({
      THUNDER: 'STORM',
      SNOW: 'WINTRY',
      SLEET: 'WINTRY',
      RAIN: 'WET',
      SHOWERS: 'WET',
      DRIZZLE: 'WET',
      FOG: 'MURK',
      MIST: 'MURK',
      HIGH_CLOUD: 'GREY',
      PARTLY_CLOUDY: 'GREY',
      CLOUDY: 'GREY',
      OVERCAST: 'GREY',
      CLEAR: 'CLEAR',
      MOSTLY_CLEAR: 'CLEAR',
    });
  });
});

describe('the lines', () => {
  it('are these, by group and event', () => {
    expect(mod.REST_LINES).toEqual({
      WET: {
        SUNRISE: ['Kettle on', 'Back to sleep', 'Lie in', 'Toast and radio', 'Snooze, no guilt'],
        SUNSET: ['Takeaway night', 'Sofa and a film', 'Soup night', 'Dry the kit bag', 'Edit your shots'],
      },
      STORM: {
        SUNRISE: ['Stay put', 'Hear it from bed', 'Stay dry indoors'],
        SUNSET: ['Order in', 'Stay in tonight'],
      },
      WINTRY: {
        SUNRISE: ['Porridge first', 'Duvet day', 'Thermals, toast'],
        SUNSET: ['Hot chocolate', 'Stew night', 'Feet up'],
      },
      MURK: {
        SUNRISE: ['Second cup', 'Slow breakfast'],
        SUNSET: ['Early night', 'Book and a brew', 'Back up photos'],
      },
      GREY: {
        SUNRISE: ['Snooze till nine', 'Proper breakfast', 'Slow start'],
        SUNSET: ['Clean filters', 'Charge batteries', 'Edit your shots', 'Telly night'],
      },
      CLEAR: {
        SUNRISE: ['Scout a new spot', 'Slow breakfast'],
        SUNSET: ['Plan a trip', 'Clean filters'],
      },
      ANY: {
        SUNRISE: ['Lie in', 'Coffee instead'],
        SUNSET: ['Night off', 'Telly and a brew'],
      },
    });
  });

  it('are exempt from suppression for the two tide types only', () => {
    expect(mod.REST_TOPIC_EXEMPT).toEqual(['SPRING_TIDE', 'KING_TIDE']);
  });

  // The hash of "date|event" picks the line; these are pinned so that every device and reload keeps them.
  it.each([
    ['2026-12-20', 'Lie in'],
    ['2026-12-21', 'Kettle on'],
    ['2026-12-22', 'Snooze, no guilt'],
  ])('keeps the line for a wet sunrise on %s', (date, line) => {
    const card = { date, targetType: 'SUNRISE', blankedReason: 'STOOD_DOWN', blankedSky: 'RAIN' };
    expect(mod.restLineFor(card)).toBe(line);
  });
});
