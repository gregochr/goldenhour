import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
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
