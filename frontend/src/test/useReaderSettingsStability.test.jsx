/**
 * `useReaderSettings` across renders: how often it reads, which of the functions and objects it returns keep their
 * identity, what one answer changes per render, and that a queued tide save dies with the page. The record's rules
 * and the tide line's ordering are in `useReaderSettings.test.jsx`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useReaderSettings from '../hooks/useReaderSettings.js';
import { getSettings, saveMapTideMode } from '../api/settingsApi.js';

vi.mock('../api/settingsApi.js', () => ({
  getSettings: vi.fn(),
  saveMapTideMode: vi.fn(),
  markPlacesHintDismissed: vi.fn(),
}));

const HOME = {
  homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69, homePlaceName: 'Morpeth',
  driveTimesCalculatedAt: '2026-09-01T10:00:00Z', postcodePromptDue: false, placesHintDue: false,
  comingUpLastSeenDate: '2026-09-10', mapTideMode: 'always',
};

const STABLE = [
  'setComingUpLastSeenDate', 'dismissPlacesHint', 'settlePlacesHint', 'startSettingsRead', 'homeSaved',
  'driveTimesRecalculated', 'saveTideMode',
];

async function drain() {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  getSettings.mockResolvedValue(HOME);
});

describe('useReaderSettings — across renders', () => {
  it('reads the settings once, whatever renders or answers follow', async () => {
    const view = renderHook(() => useReaderSettings());
    await drain();
    view.rerender();
    act(() => { view.result.current.startSettingsRead()({ ...HOME, homePostcode: 'CA12 5JR' }); });
    act(() => { view.result.current.driveTimesRecalculated('2026-09-20T10:00:00Z'); });
    view.rerender();
    await drain();

    expect(getSettings).toHaveBeenCalledTimes(1);
  });

  it('returns the same functions and home coordinates on every render, in a new object', async () => {
    saveMapTideMode.mockResolvedValue({ mapTideMode: 'off' });
    const view = renderHook(() => useReaderSettings());
    const first = view.result.current;
    await drain();
    const answered = view.result.current;
    await act(async () => { await answered.saveTideMode('off'); });
    view.rerender();
    const last = view.result.current;

    STABLE.forEach((name) => expect(last[name], name).toBe(first[name]));
    expect(last.homeCoords).toBe(answered.homeCoords);
    expect(last).not.toBe(answered);
    expect(Object.keys(last)).toEqual([
      'homePlace', 'homeCoords', 'comingUpLastSeenDate', 'setComingUpLastSeenDate', 'postcodePromptDue',
      'placesHintDue', 'dismissPlacesHint', 'settlePlacesHint', 'homeSettingsVersion', 'driveTimesVersion',
      'startSettingsRead', 'homeSaved', 'driveTimesRecalculated', 'mapTideMode', 'saveTideMode',
      'settingsPending', 'interests', 'interestsDue', 'interestsSaved', 'chooseInterests',
    ]);
  });

  it("applies the mount read's home, date and tide mode in one render", async () => {
    const seen = [];
    renderHook(() => {
      const { homePlace, comingUpLastSeenDate, mapTideMode } = useReaderSettings();
      seen.push([homePlace, comingUpLastSeenDate, mapTideMode]);
    });
    await drain();

    expect(seen).toEqual([[undefined, undefined, 'auto'], ['Morpeth', '2026-09-10', 'always']]);
  });

  it('never sends a tide choice still waiting when the page goes', async () => {
    let land;
    saveMapTideMode.mockReturnValueOnce(new Promise((resolve) => { land = resolve; }));
    const view = renderHook(() => useReaderSettings());
    await drain();
    let waiting;
    act(() => {
      void view.result.current.saveTideMode('off');
      waiting = view.result.current.saveTideMode('auto');
    });
    view.unmount();
    land({ mapTideMode: 'off' });

    expect(await waiting).toBe('ended');
    expect(saveMapTideMode).toHaveBeenCalledTimes(1);
  });
});
