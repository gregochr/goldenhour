import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useReaderSettings, { recordReducer, INITIAL_RECORD } from '../hooks/useReaderSettings.js';
import { getSettings, saveInterests } from '../api/settingsApi.js';

/** What the reader shoots, on the page's settings record (night-nav-plan.md, B1). */

vi.mock('../api/settingsApi.js', () => ({
  getSettings: vi.fn(), saveInterests: vi.fn(), saveMapTideMode: vi.fn(), markPlacesHintDismissed: vi.fn(),
}));

const HOME = {
  homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69, homePlaceName: 'Morpeth',
  nightSkyEvents: true, darkSkyNights: false, interestsAsked: true,
};
const DEFAULT = { nightSkyEvents: true, darkSkyNights: false };
const DARK = { nightSkyEvents: true, darkSkyNights: true };
const NONE = { nightSkyEvents: false, darkSkyNights: false };

/** A promise resolved by hand. */
function held() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const mounted = async (settings = HOME) => {
  getSettings.mockResolvedValue(settings);
  const hook = renderHook(() => useReaderSettings());
  await act(async () => {});
  return hook;
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('the record', () => {
  it('a change to any of the three fields makes a new record, and moves no counter', () => {
    const record = recordReducer(INITIAL_RECORD, { type: 'read', settings: HOME });
    for (const change of [{ nightSkyEvents: false }, { darkSkyNights: true }, { interestsAsked: false }]) {
      const next = recordReducer(record, { type: 'answer', settings: { ...HOME, ...change } });
      expect(next).not.toBe(record);
      expect(next.settings).toMatchObject(change);
      expect(next.homeSettingsVersion).toBe(0);
      expect(next.driveTimesVersion).toBe(0);
    }
    expect(recordReducer(record, { type: 'answer', settings: HOME })).toBe(record);
  });

  it('an interests answer changes only those three fields', () => {
    const record = recordReducer(INITIAL_RECORD, { type: 'read', settings: HOME });
    const next = recordReducer(record, {
      type: 'interests', settings: { ...DARK, interestsAsked: true, homePostcode: 'CA12 5JR' },
    });
    expect(next.settings.homePostcode).toBe('NE61 1AA');
    expect(next.settings.darkSkyNights).toBe(true);
    expect(recordReducer(INITIAL_RECORD, { type: 'interests', settings: DARK })).toBe(INITIAL_RECORD);
  });
});

describe('interests through the hook', () => {
  it('is unknown-safe: defaults and not due before the read, due only on a literal false', async () => {
    getSettings.mockReturnValue(new Promise(() => {}));
    const pending = renderHook(() => useReaderSettings());
    expect(pending.result.current.interests).toEqual(DEFAULT);
    expect(pending.result.current.interestsDue).toBe(false);

    const due = await mounted({ ...HOME, interestsAsked: false });
    expect(due.result.current.interestsDue).toBe(true);
  });

  it('keeps one object while the choices are unchanged', async () => {
    const { result, rerender } = await mounted();
    const first = result.current.interests;
    rerender();
    expect(result.current.interests).toBe(first);
  });

  it('shows the newest of rapid choices, sends one at a time, skipping the superseded', async () => {
    const first = held();
    const last = held();
    saveInterests.mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise);
    const { result } = await mounted();
    let outcomes;
    act(() => {
      outcomes = [DARK, NONE, DEFAULT].map((pair) => result.current.chooseInterests(pair));
    });
    expect(result.current.interests).toEqual(DEFAULT);
    expect(saveInterests).toHaveBeenCalledTimes(1);

    await act(async () => { first.resolve({ ...HOME, ...DARK }); });
    // The older save landed; the newest choice is still what shows.
    expect(result.current.interests).toEqual(DEFAULT);
    expect(saveInterests).toHaveBeenCalledTimes(2);
    expect(saveInterests).toHaveBeenLastCalledWith(DEFAULT);

    await act(async () => { last.resolve({ ...HOME, ...DEFAULT }); });
    expect(await Promise.all(outcomes)).toEqual(['saved', 'superseded', 'saved']);
    expect(result.current.interests).toEqual(DEFAULT);
  });

  it('a failed save puts the last confirmed pair back', async () => {
    saveInterests.mockResolvedValueOnce({ ...HOME, ...DARK }).mockRejectedValueOnce(new Error('503'));
    const { result } = await mounted();
    await act(async () => { await result.current.chooseInterests(DARK); });
    let outcome;
    await act(async () => { outcome = await result.current.chooseInterests(NONE); });

    expect(outcome).toBe('failed');
    expect(result.current.interests).toEqual(DARK);
  });

  it('an opening read never overwrites a pending choice, and one asked before a save landed keeps it', async () => {
    const save = held();
    saveInterests.mockReturnValue(save.promise);
    const { result } = await mounted();
    act(() => { result.current.chooseInterests(DARK); });
    const early = result.current.startSettingsRead();
    act(() => { early({ ...HOME }); });
    expect(result.current.interests).toEqual(DARK);

    const stale = result.current.startSettingsRead();
    await act(async () => { save.resolve({ ...HOME, ...DARK }); });
    act(() => { stale({ ...HOME, homePlaceName: 'Morpeth Town' }); });

    expect(result.current.interests).toEqual(DARK);
    // The read's other answers still applied: the save took no part in the answers' order.
    expect(result.current.homePlace).toBe('Morpeth Town');
  });

  it('a read asked after the save says what the server holds', async () => {
    saveInterests.mockResolvedValue({ ...HOME, ...DARK });
    const { result } = await mounted();
    await act(async () => { await result.current.chooseInterests(DARK); });
    act(() => { result.current.startSettingsRead()({ ...HOME, ...NONE }); });
    expect(result.current.interests).toEqual(NONE);
  });

  it('a saved home never changes the pair', async () => {
    saveInterests.mockResolvedValue({ ...HOME, ...DARK });
    const { result } = await mounted();
    await act(async () => { await result.current.chooseInterests(DARK); });
    act(() => { result.current.homeSaved({ ...HOME, ...DEFAULT }); });
    expect(result.current.interests).toEqual(DARK);
  });

  it('a save whose answer carries none of the fields keeps the pair sent, and asked', async () => {
    saveInterests.mockResolvedValue({});
    const { result } = await mounted({ ...HOME, interestsAsked: false });
    await act(async () => { await result.current.chooseInterests(DARK); });
    expect(result.current.interests).toEqual(DARK);
    expect(result.current.interestsDue).toBe(false);
  });

  it('sends nothing more once the page has gone', async () => {
    const first = held();
    saveInterests.mockReturnValueOnce(first.promise);
    const { result, unmount } = await mounted();
    let second;
    act(() => {
      result.current.chooseInterests(DARK);
      second = result.current.chooseInterests(NONE);
    });
    unmount();
    first.resolve({});
    expect(await second).toBe('ended');
    expect(saveInterests).toHaveBeenCalledTimes(1);
  });
});
