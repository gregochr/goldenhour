import { describe, it, expect } from 'vitest';
import {
  REST_LINES,
  REST_LINE_MAX_LENGTH,
  REST_SKY_GROUP,
  REST_TOPIC_EXEMPT,
  restLineFor,
  topicsAllowRestLine,
} from '../utils/restLine.js';
import { SKY_ORDER } from '../utils/skyCondition.js';

describe('REST_SKY_GROUP', () => {
  it.each(SKY_ORDER)('puts the served sky %s in a group that has lines', (sky) => {
    const group = REST_SKY_GROUP[sky];
    expect(group).toBeTruthy();
    expect(REST_LINES[group]).toBeTruthy();
  });

  it('groups the wet, storm, wintry, murk, grey and clear skies as the plan names them', () => {
    expect(REST_SKY_GROUP.THUNDER).toBe('STORM');
    expect(['SNOW', 'SLEET'].map((s) => REST_SKY_GROUP[s])).toEqual(['WINTRY', 'WINTRY']);
    expect(['RAIN', 'SHOWERS', 'DRIZZLE'].map((s) => REST_SKY_GROUP[s])).toEqual(['WET', 'WET', 'WET']);
    expect(['FOG', 'MIST'].map((s) => REST_SKY_GROUP[s])).toEqual(['MURK', 'MURK']);
    expect(['HIGH_CLOUD', 'PARTLY_CLOUDY', 'CLOUDY', 'OVERCAST'].map((s) => REST_SKY_GROUP[s]))
      .toEqual(['GREY', 'GREY', 'GREY', 'GREY']);
    expect(['CLEAR', 'MOSTLY_CLEAR'].map((s) => REST_SKY_GROUP[s])).toEqual(['CLEAR', 'CLEAR']);
  });
});

describe('REST_LINES', () => {
  const groups = [...new Set(Object.values(REST_SKY_GROUP)), 'ANY'];

  it.each(groups)('has a non-empty list for both events in %s', (group) => {
    expect(REST_LINES[group].SUNRISE.length).toBeGreaterThan(0);
    expect(REST_LINES[group].SUNSET.length).toBeGreaterThan(0);
  });

  it('keeps every line to 16 characters or fewer, so the Best row stays one line at 320px', () => {
    const all = Object.values(REST_LINES).flatMap((g) => [...g.SUNRISE, ...g.SUNSET]);
    expect(all.length).toBeGreaterThan(40);
    for (const line of all) {
      expect(line.length, line).toBeLessThanOrEqual(REST_LINE_MAX_LENGTH);
    }
    expect(REST_LINE_MAX_LENGTH).toBe(16);
  });

  it('is frozen all the way down', () => {
    expect(Object.isFrozen(REST_LINES)).toBe(true);
    expect(Object.isFrozen(REST_LINES.WET)).toBe(true);
    expect(Object.isFrozen(REST_LINES.WET.SUNRISE)).toBe(true);
    expect(Object.isFrozen(REST_SKY_GROUP)).toBe(true);
    expect(Object.isFrozen(REST_TOPIC_EXEMPT)).toBe(true);
  });
});

describe('restLineFor', () => {
  const card = (over = {}) => ({
    date: '2026-12-20', targetType: 'SUNRISE', blankedReason: 'STOOD_DOWN', blankedSky: 'RAIN', ...over,
  });

  it('gives the same card the same line every time', () => {
    const first = restLineFor(card());
    for (let i = 0; i < 5; i += 1) expect(restLineFor(card())).toBe(first);
  });

  it('draws from the served sky\'s group and the card\'s event', () => {
    expect(REST_LINES.WET.SUNRISE).toContain(restLineFor(card()));
    expect(REST_LINES.WET.SUNSET).toContain(restLineFor(card({ targetType: 'SUNSET' })));
    expect(REST_LINES.STORM.SUNSET).toContain(restLineFor(card({ targetType: 'SUNSET', blankedSky: 'THUNDER' })));
    expect(REST_LINES.CLEAR.SUNRISE).toContain(restLineFor(card({ blankedSky: 'MOSTLY_CLEAR' })));
  });

  it('varies with the date, across the whole list, and never leaves it', () => {
    const seen = new Set();
    for (let day = 1; day <= 28; day += 1) {
      const line = restLineFor(card({ date: `2026-12-${String(day).padStart(2, '0')}` }));
      expect(REST_LINES.WET.SUNRISE).toContain(line);
      seen.add(line);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('uses the no-sky lines when no sky is served', () => {
    expect(REST_LINES.ANY.SUNRISE).toContain(restLineFor(card({ blankedSky: null })));
    expect(REST_LINES.ANY.SUNSET).toContain(restLineFor(card({ blankedSky: undefined, targetType: 'SUNSET' })));
    expect(REST_LINES.ANY.SUNRISE).toContain(restLineFor(card({ blankedSky: 'NOT_A_SKY' })));
  });

  it('always uses the murk lines for a FOG reason, whatever the common sky', () => {
    for (const sky of [...SKY_ORDER, null]) {
      expect(REST_LINES.MURK.SUNRISE).toContain(restLineFor(card({ blankedReason: 'FOG', blankedSky: sky })));
    }
  });

  it('survives a missing card', () => {
    expect(REST_LINES.ANY.SUNSET).toContain(restLineFor(undefined));
  });
});

describe('topicsAllowRestLine', () => {
  const row = (type) => ({ badge: { type } });

  it('allows no topics and the two day-scoped tide types', () => {
    expect(topicsAllowRestLine([])).toBe(true);
    expect(topicsAllowRestLine([row('SPRING_TIDE'), row('KING_TIDE')])).toBe(true);
  });

  it.each(['INVERSION', 'AURORA', 'MIST', 'STORM_SURGE', 'METEOR', 'SOMETHING_NEW'])(
    'is suppressed by a %s topic',
    (type) => {
      expect(topicsAllowRestLine([row('SPRING_TIDE'), row(type)])).toBe(false);
    },
  );

  it('fails closed on an unknown list and on a row with no type', () => {
    expect(topicsAllowRestLine(undefined)).toBe(false);
    expect(topicsAllowRestLine(null)).toBe(false);
    expect(topicsAllowRestLine([{}])).toBe(false);
    expect(topicsAllowRestLine([null])).toBe(false);
  });
});
