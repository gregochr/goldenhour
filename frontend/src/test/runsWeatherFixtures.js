// The Weather calls answer as GET /api/admin/runs/weather-calls serves it (RunWeatherCallsResponse).

const GROUPS = {
  overnight: 2780, afternoon: 2520, evening: 2510, night_snow_wildlife: 660, other: 40,
};

export function weatherDay(date, overrides = {}) {
  return {
    date, total: 8510, partial: false, groups: { ...GROUPS }, bySource: { overnight: 2780 }, limitReachedAt: null,
    ...overrides,
  };
}

export const noCountDay = (date, overrides = {}) => weatherDay(date, {
  total: null, groups: null, bySource: null, ...overrides,
});

export function weatherResponse(overrides = {}) {
  return {
    days: 30,
    asOf: '2026-12-29T13:00:00Z',
    dailyLimit: 10000,
    usedToday: 3120,
    expectedByMidnight: 9400,
    busiestDay: { date: '2026-12-19', weightedCalls: 10080 },
    typicalDay: 9353,
    limitReachedAt: null,
    daily: [
      weatherDay('2026-12-26', { partial: true, total: 4000 }),
      noCountDay('2026-12-27'),
      weatherDay('2026-12-28'),
      weatherDay('2026-12-29', {
        partial: true, total: 3120, groups: { ...GROUPS, afternoon: 0, evening: 0, overnight: 2780, night_snow_wildlife: 300 },
      }),
    ],
    jobs: [
      { source: 'overnight', label: 'Overnight cycle', callsPerDay: 2850, share: 0.31 },
      { source: 'wildlife', label: 'Wildlife comfort', callsPerDay: 30, share: 0.003 },
      { source: 'admin_run', label: 'Admin runs', callsPerDay: 0, share: 0 },
    ],
    ...overrides,
  };
}
