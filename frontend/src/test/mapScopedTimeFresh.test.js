import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The scoped window time reads a forecast slot by the row's event type through a module-level table, so
 * the module is loaded fresh for each test and a sunrise row and a sunset row each find their own slot.
 */
let withScopedSolarTimes;

beforeEach(async () => {
  // Fresh load: a module-level table is static, so only a load during the test exercises it.
  vi.resetModules();
  ({ withScopedSolarTimes } = await import('../utils/mapScopedTime.js'));
});

const DATE = '2026-10-13';
const place = {
  id: 1,
  name: 'Bamburgh',
  forecastsByDate: new Map([[DATE, {
    sunrise: { solarEventTime: `${DATE}T06:00:00` },
    sunset: { solarEventTime: `${DATE}T17:00:00` },
  }]]),
};
const row = (eventType, time) => ({
  id: `solar:${DATE}:${eventType}`, kind: 'solar', date: DATE, eventType, time, served: false, past: true,
});

describe('withScopedSolarTimes: the slot a window reads', () => {
  it('takes a sunrise window\'s time from the sunrise slot and a sunset window\'s from the sunset slot', () => {
    const [sunrise, sunset] = withScopedSolarTimes({
      events: [row('SUNRISE', '06:30'), row('SUNSET', '17:30')],
      spots: [{ id: 1 }],
      locations: [place],
      formatTimeUk: (raw) => raw.slice(11, 16),
    });

    expect(sunrise.time).toBe('06:00');
    expect(sunset.time).toBe('17:00');
  });

  it('leaves a window that is neither a sunrise nor a sunset as it was', () => {
    const events = [row('AURORA', '23:00')];
    const out = withScopedSolarTimes({
      events, spots: [{ id: 1 }], locations: [place], formatTimeUk: (raw) => raw.slice(11, 16),
    });

    expect(out[0]).toBe(events[0]);
  });
});
