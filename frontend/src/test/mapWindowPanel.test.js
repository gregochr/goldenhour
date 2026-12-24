import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSelectedWindow, buildWindowRows } from '../utils/mapWindowPanel.js';
import { EVENT_KIND } from '../utils/mapEvents.js';
import { windowKey } from '../utils/windowKeys.js';
import { GATED_STATE } from '../utils/pickScope.js';
import { buildPanelRegionRows } from '../utils/mapDrilldown.js';

vi.mock('../utils/mapDrilldown.js', () => ({ buildPanelRegionRows: vi.fn() }));

const DATE = '2026-01-15';
const KEY = windowKey(DATE, 'SUNSET');
const EVENT = { kind: EVENT_KIND.SOLAR, date: DATE, eventType: 'SUNSET' };
const POINTS = [{ id: 1 }];
const HEAT = { pointsByKey: new Map([[`${DATE}:SUNSET`, POINTS]]) };
const REGION_PICK = { headline: 'Why here', locationName: null, locationId: null };

describe('buildSelectedWindow', () => {
  const selected = (over = {}) => buildSelectedWindow({
    windowPanelOpen: true,
    activeMapEvent: EVENT,
    heat: HEAT,
    windowCardsByKey: new Map([[KEY, { key: KEY, pick: REGION_PICK }]]),
    bestBetKey: KEY,
    ...over,
  });

  it('reads the window scores while the panel is open', () => {
    expect(selected().panelPoints).toBe(POINTS);
  });

  it('reads no scores while the panel is closed', () => {
    expect(selected({ windowPanelOpen: false }).panelPoints).toEqual([]);
  });

  it('finds the card of a served solar window', () => {
    expect(selected().selectedCard.key).toBe(KEY);
  });

  it.each([
    ['a past window', { past: true }],
    ['an unserved window', { served: false }],
    ['a night', { kind: EVENT_KIND.ASTRO }],
  ])('finds no card for %s', (label, over) => {
    expect(selected({ activeMapEvent: { ...EVENT, ...over } }).selectedCard).toBeNull();
  });

  it('carries a pick that names no place', () => {
    expect(selected().regionOnlyPick).toBe(REGION_PICK);
  });

  it.each([
    ['name', { locationName: 'Kelso' }],
    ['id', { locationId: 1 }],
  ])('drops a pick that names a place by %s', (label, over) => {
    const card = { key: KEY, pick: { ...REGION_PICK, ...over } };
    expect(selected({ windowCardsByKey: new Map([[KEY, card]]) }).regionOnlyPick).toBeNull();
  });

  it('shows the reason asked for on this window', () => {
    expect(selected().bestBetShown).toBe(true);
  });

  it('hides a reason asked for on another window', () => {
    expect(selected({ bestBetKey: 'other' }).bestBetShown).toBe(false);
  });

  it('hides a reason with no headline to give', () => {
    const card = { key: KEY, pick: { ...REGION_PICK, headline: '' } };
    expect(selected({ windowCardsByKey: new Map([[KEY, card]]) }).bestBetShown).toBe(false);
  });
});

describe('buildWindowRows', () => {
  const ROWS = [{ name: 'Borders' }, { name: 'Fife' }];
  const MINE = { id: 1 };
  const GATED = { id: 2 };
  const built = (over = {}) => buildWindowRows({
    regionVerdictIndex: null,
    activeMapEvent: EVENT,
    regionsInScope: [],
    activeDriveMap: null,
    regionPicks: null,
    verdictScopePool: [MINE, GATED],
    activeStates: new Map([['#2', GATED_STATE]]),
    windowPanelOpen: true,
    panelPoints: POINTS,
    openMapMenu: null,
    heat: HEAT,
    panelRegion: null,
    ...over,
  });

  beforeEach(() => { buildPanelRegionRows.mockReset().mockReturnValue(ROWS); });

  it('builds the panel rows while the panel is open', () => {
    expect(built().panelRows).toBe(ROWS);
  });

  it('builds no panel rows while it is closed', () => {
    expect(built({ windowPanelOpen: false }).panelRows).toEqual([]);
  });

  it('counts only the places inside the picks', () => {
    built();
    expect(buildPanelRegionRows).toHaveBeenCalledWith(expect.objectContaining({ spots: [MINE] }));
  });

  it('builds the Regions menu rows over the window scores', () => {
    built({ windowPanelOpen: false, openMapMenu: 'jump' });
    expect(buildPanelRegionRows).toHaveBeenCalledWith(expect.objectContaining({ points: POINTS }));
  });

  it.each([
    ['a night', { kind: EVENT_KIND.ASTRO }],
    ['an unserved window', { served: false }],
  ])('builds no Regions menu rows for %s', (label, over) => {
    expect(built({ openMapMenu: 'jump', activeMapEvent: { ...EVENT, ...over } }).jumpMenuRows).toEqual([]);
  });

  it('finds the entered region among the panel rows', () => {
    expect(built({ panelRegion: 'Fife' }).panelRegionRow).toBe(ROWS[1]);
  });

  it('gives no region row for a name the window lacks', () => {
    expect(built({ panelRegion: 'Gower' }).panelRegionRow).toBeNull();
  });

  it('builds no menu rows while the Regions menu is closed', () => {
    vi.mocked(buildPanelRegionRows).mockReturnValue(ROWS);
    expect(built().jumpMenuRows).toEqual([]);
  });

  it('builds the menu rows over no scores for a window that holds none', () => {
    vi.mocked(buildPanelRegionRows).mockReturnValue(ROWS);
    built({ openMapMenu: 'jump', windowPanelOpen: false, heat: null });
    expect(vi.mocked(buildPanelRegionRows).mock.calls.at(-1)[0].points).toEqual([]);
  });
});
