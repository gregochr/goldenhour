import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, renderHook, act } from '@testing-library/react';
import { useNightChoices, useNightNav, useNightSequence } from '../hooks/useNightNav.js';
import SunNightSwitch from '../components/map/SunNightSwitch.jsx';
import { nightRows } from '../utils/mapSequences.js';
import { auroraBlock, night } from './nightFixtures.js';

vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));

const TODAY = '2026-09-02';
const nightList = (nights) => nightRows({
  nights, layerByDate: {}, todayStr: TODAY, forecastDates: new Set(), formatTimeUk: () => '21:00',
});

function navArgs(overrides = {}) {
  return {
    allRows: [], modeRows: [], activeRow: null, activeIndex: -1, eventType: 'SUNSET', nightDate: null, date: TODAY,
    sequence: {
      served: [], offered: new Set(), onScreen: null, status: 'ready', todayStr: TODAY, forecastDates: new Set(),
    },
    choices: { emptySwitch: false, setEmptySwitch: vi.fn(), setShowDarkSkyVisit: vi.fn(), clearChoices: vi.fn() },
    interests: null, selectRow: vi.fn(), setEventType: vi.fn(), setLocalNightDate: vi.fn(),
    setUserHasOverriddenEvent: vi.fn(), pendingTopicAnnounceRef: { current: null }, locations: [], todayStr: TODAY,
    onViewClosed: vi.fn(), autoEventType: null, mapScreen: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});
afterEach(() => vi.useRealTimers());

describe('useNightNav', () => {
  it('moves the night on screen to the other layer, and does nothing from Sun', () => {
    const rows = nightList([night(TODAY, { aurora: auroraBlock() })]);
    const inNight = navArgs({ eventType: 'AURORA', activeRow: rows[0], allRows: rows, modeRows: rows });
    const { result } = renderHook(() => useNightNav(inNight));
    expect(result.current.layer).toBe('AURORA');
    act(() => result.current.setLayer('ASTRO'));
    expect(inNight.selectRow).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'ASTRO', date: TODAY }));

    const inSun = navArgs();
    const sun = renderHook(() => useNightNav(inSun));
    act(() => sun.result.current.setLayer('ASTRO'));
    act(() => sun.result.current.setMode('sun'));
    expect(inSun.selectRow).not.toHaveBeenCalled();
    expect(sun.result.current.layer).toBeNull();
  });

  it('leaves the reader where they are when there is no sun window to go back to', () => {
    const args = navArgs({ eventType: 'ASTRO' });
    const { result } = renderHook(() => useNightNav(args));
    act(() => result.current.setMode('sun'));
    expect(args.setEventType).not.toHaveBeenCalled();
    act(() => result.current.showDarkSky());
    expect(args.choices.setShowDarkSkyVisit).toHaveBeenCalledWith(true);
    expect(args.selectRow).not.toHaveBeenCalled();
  });

  it('reopens on the named event when no forecast says which window is next', async () => {
    const args = navArgs({ autoEventType: 'SUNRISE', mapScreen: { open: true }, onSelectDate: vi.fn() });
    const { rerender } = renderHook((props) => useNightNav(props), { initialProps: args });
    await act(async () => { rerender({ ...args, mapScreen: { open: false } }); });
    expect(args.setEventType).toHaveBeenCalledWith('SUNRISE');
    expect(args.onSelectDate).toHaveBeenCalledWith(null);
    await act(async () => { rerender(args); });
    await act(async () => { rerender({ ...args, autoEventType: null, mapScreen: { open: false } }); });
    expect(args.setEventType).toHaveBeenLastCalledWith('SUNSET');
  });
});

describe('useNightSequence with no nights asked yet', () => {
  it('reads as loading with nothing to show', () => {
    const { result } = renderHook(() => {
      const choices = useNightChoices();
      return useNightSequence({
        nights: undefined, interests: null, choices, eventType: 'SUNSET', nightDate: null, mapTodayStr: TODAY,
        forecastDates: new Set(),
      });
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.served).toEqual([]);
  });
});

describe('SunNightSwitch', () => {
  it('moves with every arrow key, ignores other keys and names Night plainly by default', () => {
    const onChange = vi.fn();
    render(<SunNightSwitch mode="night" onChange={onChange} />);
    const [sun, nightButton] = screen.getAllByRole('radio');
    expect(nightButton).toHaveAccessibleName('Night');
    expect(nightButton).toHaveTextContent('Night');
    fireEvent.keyDown(nightButton, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    ['ArrowLeft', 'ArrowUp', 'ArrowDown'].forEach((key) => fireEvent.keyDown(nightButton, { key }));
    expect(onChange.mock.calls).toEqual([['sun'], ['sun'], ['sun']]);
    expect(document.activeElement).toBe(sun);
  });
});
