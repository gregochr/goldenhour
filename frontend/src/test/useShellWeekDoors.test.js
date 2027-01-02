import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellWeekDoors from '../hooks/useShellWeekDoors.js';
import { weekBestOf } from '../utils/weekBest.js';
import { areaMapWindow } from '../utils/areaFind.js';

vi.mock('../utils/weekBest.js', () => ({ weekBestOf: vi.fn() }));
vi.mock('../utils/areaFind.js', () => ({ areaMapWindow: vi.fn() }));

const WINDOW = { date: '2026-12-24', eventType: 'SUNSET' };
const BEST = { ...WINDOW, locationId: 2, place: 'Saltburn' };
// A line naming an area: no place and no id.
const SPOTS = [{ id: 1, name: 'Whitby' }, { id: 2, name: 'Saltburn' }, { id: 3, name: 'Staithes' }];
const AREA = { id: 5, locationIds: [1, 2] };
const base = () => ({
  heatSpots: SPOTS, openMap: vi.fn(), showOnMap: vi.fn(), heatStripCards: [{ key: 'k' }],
  forecastDates: ['2026-12-24'], todayStr: '2026-12-24', areaFind: { outlook: new Map([[5, 'outlook']]) },
  setAreaSheet: vi.fn(),
});
function run(over = {}) {
  const input = { ...base(), ...over };
  const view = renderHook(() => useShellWeekDoors(input));
  return { input, view, doors: view.result.current };
}
const from = document.createElement('button');

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(weekBestOf).mockReturnValue(BEST);
  vi.mocked(areaMapWindow).mockReturnValue({ date: '2026-12-25', targetType: 'SUNRISE' });
});

describe('useShellWeekDoors', () => {
  it('opens a place chip on its window, framing home and the place', () => {
    const { input, doors } = run();
    const focus = { kind: 'location', id: 1, name: 'Whitby' };
    doors.openYourPlace({ window: WINDOW, focus, from });
    expect(input.openMap).toHaveBeenCalledWith({ window: WINDOW, focus, from, frame: 'home-and-place' });
  });

  it('opens an area chip with the area\'s own spots named, and no frame', () => {
    const { input, doors } = run();
    doors.openYourPlace({ window: WINDOW, focus: { kind: 'area', area: AREA }, from });
    expect(input.openMap).toHaveBeenCalledWith({
      window: WINDOW, focus: { kind: 'names', focusNames: ['Whitby', 'Saltburn'] }, from,
    });
  });

  it('names the week\'s best from the strip, the days shown and today, once per change', () => {
    const { input, view, doors } = run();
    view.rerender();
    expect(weekBestOf).toHaveBeenCalledTimes(1);
    expect(weekBestOf).toHaveBeenCalledWith(input.heatStripCards, input.forecastDates, input.todayStr);
    expect(doors.weekBest).toBe(BEST);
  });

  it.each(['heatStripCards', 'forecastDates', 'todayStr', 'showOnMap'])('reads the best again when %s changes', (name) => {
    const { input, view } = run();
    input[name] = name === 'todayStr' ? '2026-12-25' : name === 'showOnMap' ? vi.fn() : [];
    view.rerender();
    expect(weekBestOf).toHaveBeenCalledTimes(2);
  });

  it('names no best with no map door', () => {
    expect(run({ showOnMap: null }).doors.weekBest).toBeNull();
    expect(weekBestOf).not.toHaveBeenCalled();
  });

  it('opens the best on its window and place, focus returning to the button', () => {
    const { input, doors } = run();
    doors.openWeekBest({ currentTarget: from });
    expect(input.openMap).toHaveBeenCalledWith({
      window: WINDOW, focus: { kind: 'location', id: 2, name: 'Saltburn' }, from, frame: 'home-and-place',
    });
  });

  it('keeps a place id of 0 as the place to focus', () => {
    vi.mocked(weekBestOf).mockReturnValue({ ...BEST, locationId: 0 });
    const { input, doors } = run();
    doors.openWeekBest({ currentTarget: from });
    expect(input.openMap.mock.calls[0][0].focus).toStrictEqual({ kind: 'location', id: 0, name: 'Saltburn' });
  });

  it('still focuses a named place that has no id, by its name', () => {
    vi.mocked(weekBestOf).mockReturnValue({ ...BEST, locationId: null });
    const { input, doors } = run();
    doors.openWeekBest({ currentTarget: from });
    expect(input.openMap.mock.calls[0][0]).toMatchObject({
      focus: { kind: 'location', id: null, name: 'Saltburn' },
    });
  });

  it('names no place to focus where the line names an area and no place', () => {
    vi.mocked(weekBestOf).mockReturnValue({ ...BEST, locationId: null, place: null, region: 'North East' });
    const { input, doors } = run();
    doors.openWeekBest({ currentTarget: from });
    expect(input.openMap.mock.calls[0][0]).toMatchObject({ focus: null });
    expect(input.openMap.mock.calls[0][0]).not.toHaveProperty('frame');
  });

  it('opens nothing when there is no best', () => {
    vi.mocked(weekBestOf).mockReturnValue(null);
    const { input, doors } = run();
    doors.openWeekBest({ currentTarget: from });
    expect(input.openMap).not.toHaveBeenCalled();
  });

  it('closes the area sheet and opens its best window with its spots named', () => {
    const { input, doors } = run();
    doors.showAreaOnMap(AREA);
    expect(areaMapWindow).toHaveBeenCalledWith(input.heatStripCards, 'outlook');
    expect(input.setAreaSheet).toHaveBeenCalledWith(null);
    expect(input.openMap).toHaveBeenCalledWith({
      window: { date: '2026-12-25', eventType: 'SUNRISE' },
      focus: { kind: 'names', focusNames: ['Whitby', 'Saltburn'] },
    });
  });

  it('keeps the area sheet up when the area has no window for the map', () => {
    vi.mocked(areaMapWindow).mockReturnValue(null);
    const { input, doors } = run({ areaFind: { outlook: null } });
    doors.showAreaOnMap(AREA);
    expect(areaMapWindow).toHaveBeenCalledWith(input.heatStripCards, undefined);
    expect(input.setAreaSheet).not.toHaveBeenCalled();
    expect(input.openMap).not.toHaveBeenCalled();
  });
});
