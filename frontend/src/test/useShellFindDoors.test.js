import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellFindDoors from '../hooks/useShellFindDoors.js';
import useFindKeys from '../hooks/useFindKeys.js';
import useFindPicks from '../hooks/useFindPicks.js';
import { topWindowFor } from '../utils/planSearch.js';
import { mapFindWindowsOf } from '../utils/shellDerivations.js';

vi.mock('../hooks/useFindKeys.js', () => ({ default: vi.fn(() => 'open-find') }));
vi.mock('../hooks/useFindPicks.js', () => ({
  default: vi.fn(() => ({
    mapFindWindows: 'windows', pickFindLocation: 'loc', pickFindWindow: 'win', pickFindRegion: 'region',
    pickFindArea: 'area',
  })),
}));
vi.mock('../utils/planSearch.js', () => ({ topWindowFor: vi.fn() }));
vi.mock('../utils/shellDerivations.js', () => ({ mapFindWindowsOf: vi.fn(() => 'map-windows') }));

const fn = () => vi.fn();
const shell = document.createElement('div');
shell.innerHTML = '<button data-testid="window-first-search">Find</button>';

const base = () => ({
  showOnMap: fn(), operationsShown: false, searchSeed: '', setSearchSeed: fn(), stackedOverLayer: true,
  guideModal: true, setLensPopover: fn(), shellRef: { current: shell }, mapOpen: true, onFindOpenChange: fn(),
  sheetCard: { key: '2026-12-24:SUNSET' }, areaSheet: { id: 1 }, heatStripCards: [{ key: 'k' }], forecastDates: ['2026-12-24'],
  detailScoreIndex: new Map(), openMap: fn(), overtake: fn(), onFindOnMap: fn(), areaFromFindRef: { current: false },
  openSheetLayer: fn(), setOrigin: fn(), setAreaSheet: fn(),
});
function run(over = {}) {
  const input = { ...base(), ...over };
  const { result } = renderHook(() => useShellFindDoors(input));
  return { input, doors: result.current };
}
const PLACE = { id: 7, name: 'Saltburn' };

beforeEach(() => vi.clearAllMocks());

describe('useShellFindDoors', () => {
  it('opens a window on the map, framing home and the place', () => {
    const { input, doors } = run();
    doors.openWindowOnMap('2026-12-24:SUNSET');
    expect(input.showOnMap).toHaveBeenCalledWith({
      kind: 'event', date: '2026-12-24', eventType: 'SUNSET', frame: 'home-and-place',
    });
  });

  it('sends the tapped topic\'s type in capitals', () => {
    const { input, doors } = run();
    doors.openWindowOnMap('2026-12-24:SUNSET', 'inversion');
    expect(input.showOnMap.mock.calls[0][0].topicType).toBe('INVERSION');
  });

  it.each(['2026-12-24', ':SUNSET', '2026-12-24:'])('opens nothing for the malformed window key "%s"', (key) => {
    const { input, doors } = run();
    doors.openWindowOnMap(key);
    expect(input.showOnMap).not.toHaveBeenCalled();
  });

  it('opens nothing with no map door', () => {
    expect(() => run({ showOnMap: null }).doors.openWindowOnMap('2026-12-24:SUNSET')).not.toThrow();
  });

  it.each([false, true])('offers Find off Operations only (on Operations: %s)', (operationsShown) => {
    expect(run({ operationsShown }).doors.findOffered).toBe(!operationsShown);
  });

  it('hands Find\'s key hook the shell\'s state and returns its opener', () => {
    const { input, doors } = run();
    expect(useFindKeys).toHaveBeenCalledWith({
      searchSeed: '', setSearchSeed: input.setSearchSeed, findOffered: true, stackedOverLayer: true,
      guideModal: true, setLensPopover: input.setLensPopover, shellRef: input.shellRef, mapOpen: true,
      onFindOpenChange: input.onFindOpenChange, sheetCard: input.sheetCard, areaSheet: input.areaSheet,
    });
    expect(doors.openFind).toBe('open-find');
  });

  it('hands the picks hook its doors and returns the picks', () => {
    const { input, doors } = run();
    expect(useFindPicks).toHaveBeenCalledWith({
      heatStripCards: input.heatStripCards, forecastDates: input.forecastDates, mapOpen: true,
      overtake: input.overtake, onFindOnMap: input.onFindOnMap, areaFromFindRef: input.areaFromFindRef,
      openSheetLayer: input.openSheetLayer, openPlace: expect.any(Function),
      openWindowOnMap: doors.openWindowOnMap, setOrigin: input.setOrigin, setAreaSheet: input.setAreaSheet,
    });
    expect(doors).toMatchObject({
      mapFindWindows: 'windows', pickFindLocation: 'loc', pickFindWindow: 'win', pickFindRegion: 'region',
      pickFindArea: 'area',
    });
  });

  it('finds the masthead\'s Find button, and nothing before the shell is drawn', () => {
    expect(run().doors.findButton()).toBe(shell.firstChild);
    expect(run({ shellRef: { current: null } }).doors.findButton()).toBeNull();
  });

  it('opens a place on its best window, returning focus where it was asked to', () => {
    vi.mocked(topWindowFor).mockReturnValue({ date: '2026-12-25', targetType: 'SUNRISE' });
    const { input, doors } = run();
    const from = document.createElement('button');
    doors.openPlaceOnMap(PLACE, from);
    expect(mapFindWindowsOf).toHaveBeenCalledWith(input.heatStripCards, input.forecastDates);
    expect(topWindowFor).toHaveBeenCalledWith(PLACE, 'map-windows', input.detailScoreIndex);
    expect(input.openMap).toHaveBeenCalledWith({
      window: { date: '2026-12-25', eventType: 'SUNRISE' },
      focus: { kind: 'location', id: 7, name: 'Saltburn' },
      from,
    });
  });

  it('opens a place with no rated window on the window the map is on, by name when it has no id', () => {
    vi.mocked(topWindowFor).mockReturnValue(null);
    const { input, doors } = run();
    doors.openPlaceOnMap({ name: 'Saltburn' }, null);
    expect(input.openMap).toHaveBeenCalledWith({
      window: null, focus: { kind: 'location', id: null, name: 'Saltburn' }, from: null,
    });
  });

  it('opens a place picked in Find with focus returning to the Find button', () => {
    const { input } = run();
    vi.mocked(useFindPicks).mock.calls[0][0].openPlace(PLACE);
    expect(input.openMap.mock.calls[0][0].from).toBe(shell.firstChild);
  });
});
