import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useShellScreenState from '../hooks/useShellScreenState.js';
import useMapViewState from '../hooks/useMapViewState.js';
import useScreenReport from '../hooks/useScreenReport.js';

vi.mock('../hooks/useMapViewState.js', () => ({ default: vi.fn() }));
vi.mock('../hooks/useScreenReport.js', () => ({ default: vi.fn() }));

const PANE = <div />;
const report = vi.fn();

function run(input, mapOpen = false) {
  vi.mocked(useMapViewState).mockReturnValue({ mapOpen, mapTitleRef: 'title' });
  const { result } = renderHook(() => useShellScreenState({
    mapPane: PANE, operationsOpen: false, operationsPane: null, onScreenChange: report, ...input,
  }));
  return result.current;
}

beforeEach(() => vi.clearAllMocks());

describe('useShellScreenState', () => {
  it('builds the map view\'s state from the pane and whether Operations shows', () => {
    const state = run({ operationsOpen: true, operationsPane: PANE });
    expect(useMapViewState).toHaveBeenCalledWith({ hasMapPane: true, operationsShown: true });
    expect(state).toMatchObject({ hasMapPane: true, operationsShown: true, mapTitleRef: 'title' });
  });

  it('has no map with no pane, and no Operations for a reader handed none', () => {
    const state = run({ mapPane: null, operationsOpen: true });
    expect(useMapViewState).toHaveBeenCalledWith({ hasMapPane: false, operationsShown: false });
    expect(state).toMatchObject({ hasMapPane: false, operationsShown: false });
  });

  it.each([
    ['plan', {}, false],
    ['map', {}, true],
    ['operations', { operationsOpen: true, operationsPane: PANE }, true],
  ])('reports %s to App', (screenName, input, mapOpen) => {
    run(input, mapOpen);
    expect(useScreenReport).toHaveBeenCalledWith(screenName, report);
  });
});

describe('useShellScreenState: the pane\'s route and the menu button', () => {
  const route = { date: '2026-12-24', eventType: 'SUNSET', locationId: 4 };
  const applied = (next, prev) => {
    const setMapRoute = vi.fn();
    vi.mocked(useMapViewState).mockReturnValue({ mapOpen: false, setMapRoute });
    const { result } = renderHook(() => useShellScreenState({ mapPane: PANE, operationsOpen: false }));
    act(() => { result.current.handleMapRoute(next); });
    return setMapRoute.mock.calls[0][0](prev);
  };

  it('keeps the same object while date, event and place are unchanged', () => {
    expect(applied({ ...route }, route)).toBe(route);
  });

  it.each([
    ['date', { date: '2026-12-25' }],
    ['event', { eventType: 'SUNRISE' }],
    ['place', { locationId: 5 }],
  ])('takes the new route when the %s changes', (_name, change) => {
    const next = { ...route, ...change };
    expect(applied(next, route)).toBe(next);
  });

  it('takes whatever comes first or clears', () => {
    expect(applied(route, null)).toBe(route);
    expect(applied(null, route)).toBeNull();
  });

  it('keeps one handler and one menu button ref across renders', () => {
    const setMapRoute = vi.fn();
    vi.mocked(useMapViewState).mockReturnValue({ mapOpen: false, setMapRoute });
    const { result, rerender } = renderHook(() => useShellScreenState({ mapPane: PANE, operationsOpen: false }));
    const { handleMapRoute, menuBtnRef } = result.current;
    rerender();
    expect(result.current.handleMapRoute).toBe(handleMapRoute);
    expect(result.current.menuBtnRef).toBe(menuBtnRef);
    expect(menuBtnRef).toStrictEqual({ current: null });
  });
});
