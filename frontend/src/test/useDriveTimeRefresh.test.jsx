import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import useDriveTimeRefresh from '../hooks/useDriveTimeRefresh.js';
import { refreshDriveTimes } from '../api/settingsApi';

vi.mock('../api/settingsApi', () => ({ refreshDriveTimes: vi.fn() }));

beforeEach(() => { refreshDriveTimes.mockReset(); });

const RESULT = { locationsUpdated: 12, calculatedAt: '2026-04-01T10:00:00Z' };

const draw = (settings = { homePostcode: 'DH1 3LE' }) => {
  const setFocusRequest = vi.fn();
  const setSettings = vi.fn();
  const onDriveTimesRefreshed = vi.fn();
  const onDriveTimesRecalculated = vi.fn();
  const view = renderHook(() => useDriveTimeRefresh({
    setFocusRequest, settings, setSettings, onDriveTimesRefreshed, onDriveTimesRecalculated,
  }));
  return {
    ...view, setFocusRequest, setSettings, onDriveTimesRefreshed, onDriveTimesRecalculated,
  };
};
const refresh = (result) => act(async () => { await result.current.handleRefresh(); });
/** The refs of the last focus request, compared by identity. */
const landsOn = (setFocusRequest, ...refs) => {
  const asked = setFocusRequest.mock.lastCall[0];
  expect(asked).toHaveLength(refs.length);
  refs.forEach((ref, i) => { expect(asked[i]).toBe(ref); });
};

describe('useDriveTimeRefresh', () => {
  it('starts idle, with two ids, and a home it has not measured from', () => {
    const { result } = draw();
    expect(result.current).toMatchObject({
      refreshing: false, refreshResult: null, refreshError: null, postcodeChanged: true,
    });
    expect(result.current.refreshResultId).not.toBe(result.current.refreshErrorId);
  });

  it.each([
    ['no settings', null],
    ['no home', { homePostcode: null }],
  ])('has nothing to measure from with %s', (_label, settings) => {
    const { result } = draw(settings);
    expect(result.current.postcodeChanged).toBe(false);
  });

  it('counts the same postcode as measured however it is written', () => {
    const { result } = draw();
    act(() => { result.current.setDriveTimesPostcode('dh13le'); });
    expect(result.current.postcodeChanged).toBe(false);
  });

  it('is busy on the spinner’s status line, with the old result and error gone', async () => {
    refreshDriveTimes.mockRejectedValueOnce(new Error('down'));
    const { result, setFocusRequest } = draw();
    await refresh(result);
    refreshDriveTimes.mockReturnValue(new Promise(() => {}));
    act(() => { void result.current.handleRefresh(); });
    expect(result.current).toMatchObject({ refreshing: true, refreshResult: null, refreshError: null });
    landsOn(setFocusRequest, result.current.refreshStatusRef);
  });

  it('drops an earlier result when asked again', async () => {
    refreshDriveTimes.mockResolvedValue(RESULT);
    const { result } = draw();
    await refresh(result);
    refreshDriveTimes.mockReturnValue(new Promise(() => {}));
    act(() => { void result.current.handleRefresh(); });
    expect(result.current.refreshResult).toBeNull();
  });

  it('on success: keeps the result, stamps the settings, tells the page and lands on dismiss', async () => {
    refreshDriveTimes.mockResolvedValue(RESULT);
    const view = draw();
    await refresh(view.result);

    expect(view.result.current).toMatchObject({
      refreshing: false, refreshResult: RESULT, postcodeChanged: false,
    });
    const writer = view.setSettings.mock.calls[0][0];
    expect(writer({ a: 1 })).toEqual({ a: 1, driveTimesCalculatedAt: RESULT.calculatedAt });
    expect(writer(null)).toBeNull();
    expect(view.onDriveTimesRefreshed).toHaveBeenCalledExactlyOnceWith();
    expect(view.onDriveTimesRecalculated).toHaveBeenCalledExactlyOnceWith(RESULT.calculatedAt);
    landsOn(view.setFocusRequest, view.result.current.refreshDismissRef);
  });

  it('forgets the result on dismissing it, and lands on the stamp, then the button', async () => {
    refreshDriveTimes.mockResolvedValue(RESULT);
    const { result, setFocusRequest } = draw();
    await refresh(result);
    act(() => { result.current.dismissRefreshResult(); });
    expect(result.current.refreshResult).toBeNull();
    landsOn(setFocusRequest, result.current.driveCalcRef, result.current.refreshBtnRef);
  });

  it('manages an answer that arrives with no home, and no one to tell', async () => {
    refreshDriveTimes.mockResolvedValue(RESULT);
    const setSettings = vi.fn();
    const { result } = renderHook(() => useDriveTimeRefresh({
      setFocusRequest: vi.fn(), settings: null, setSettings,
    }));
    await refresh(result);
    expect(result.current).toMatchObject({ refreshResult: RESULT, refreshError: null });
    expect(setSettings).toHaveBeenCalledTimes(1);
  });

  it.each([
    [429, 'Wait an hour', 'Wait an hour'],
    [429, undefined, 'Drive times were refreshed recently. Please wait before trying again.'],
    [400, 'ignored', 'Set a home location first.'],
    [500, 'ignored', 'Something went wrong — please try again.'],
    [undefined, undefined, 'Something went wrong — please try again.'],
  ])('on a %s shows its sentence and lands on the button, then the error', async (status, error, text) => {
    refreshDriveTimes.mockRejectedValue(status ? { response: { status, data: error ? { error } : {} } } : new Error());
    const view = draw();
    await refresh(view.result);

    expect(view.result.current).toMatchObject({ refreshing: false, refreshError: text, postcodeChanged: true });
    expect(view.onDriveTimesRefreshed).not.toHaveBeenCalled();
    expect(view.onDriveTimesRecalculated).not.toHaveBeenCalled();
    landsOn(view.setFocusRequest, view.result.current.refreshBtnRef, view.result.current.refreshErrorRef);
  });
});
