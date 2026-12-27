import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * When the map offers its "My area" framing, and the past heat of a pane that has none. What breaks if these fail:
 * the reader is shown a "My area / Everywhere" switch whose two halves are identical or empty, or a pane with no past
 * window draws one. The module is imported afresh for each test so its shared empty value is the one
 * under test: imported once for the file, Stryker cannot say which test reaches it.
 */

let paneHeat;

beforeEach(async () => {
  vi.resetModules();
  paneHeat = await import('../utils/paneHeat.js');
});

const spot = (id, regionName) => ({ id, regionName, lat: 55 + id / 10, lng: -1.5, name: `spot ${id}` });
const NEAR = spot(1, 'Near');
const FAR = spot(2, 'Far');
const reach = (near, far) => new Map([[1, { driveMinutes: near }], [2, { driveMinutes: far }]]);

const build = (over = {}) => paneHeat.buildPaneHeat({
  heatSpots: [NEAR, FAR],
  heatPointSets: new Map(),
  servedWindowStates: new Map(),
  heatStripCards: [],
  pastHeat: { windows: [], pointSets: new Map(), windowStates: new Map() },
  tideByWindow: null,
  reachById: reach(10, 999),
  homePlace: 'NE1',
  todayStr: '2026-12-27',
  origin: null,
  effectiveReachById: new Map(),
  allowedLocationIds: null,
  homeSettingsVersion: 1,
  driveTimesVersion: 2,
  ...over,
});

describe('the map\'s "My area" framing', () => {
  it.each([
    ['a saved home with a region out of reach', {}, true],
    ['no home saved and no origin', { homePlace: null }, false],
    ['every region within reach', { reachById: reach(10, 20) }, false],
    ['no region within reach', { reachById: reach(999, 999) }, false],
  ])('is offered or not with %s', (_name, over, expected) => {
    expect(build(over).hasHome).toBe(expected);
  });

  it('marks the framing with the reader\'s own settings', () => {
    expect(build().framingMark).toBe('home|1|2|');
  });
});

describe('a pane with no past window', () => {
  it('has no past windows at all', () => {
    const past = paneHeat.buildPastHeat({
      heatStripCards: [], pastSolarWindows: [], locations: [], todayStr: '2026-12-27', allowedLocationIds: null,
    });

    expect(past.windows).toEqual([]);
  });
});
