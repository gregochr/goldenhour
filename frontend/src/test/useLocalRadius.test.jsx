import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import useLocalRadius, { DEFAULT_RADIUS_MILES } from '../hooks/useLocalRadius.js';

const HOME = {
  homePostcode: 'EH1 1BB', homeLatitude: 55.95, homePlaceName: 'Edinburgh',
  driveTimesCalculatedAt: '2026-04-01T10:00:00Z',
};

/** A write the test answers itself. */
const write = (latest = true) => {
  let resolve; let reject;
  const done = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { done, isLatest: () => latest, resolve, reject };
};

const draw = ({ settings = HOME, next = write() } = {}) => {
  const setSettings = vi.fn();
  const setDriveTimesPostcode = vi.fn();
  const homeWrites = { saveRadius: vi.fn(() => next), saveRadiusOnLeave: vi.fn(() => null) };
  const view = renderHook(() => useLocalRadius({
    settings, setSettings, homeWrites, setDriveTimesPostcode,
  }));
  return { ...view, setSettings, setDriveTimesPostcode, homeWrites, next };
};
const commit = (result, ...args) => act(() => { void result.current.handleRadiusCommit(...args); });
const settle = (fn) => act(async () => { fn(); });
/** What the settings writer would turn `prev` into. */
const merged = (setSettings, prev) => setSettings.mock.calls[0][0](prev);

describe('useLocalRadius', () => {
  it('starts with no radius, idle; the default it offers is 22', () => {
    const { result } = draw();
    expect(result.current).toMatchObject({ radius: null, radiusSaving: false, radiusError: false });
    expect(DEFAULT_RADIUS_MILES).toBe(22);
  });

  it.each([
    ['settings not read', null],
    ['no home', { homePostcode: null, homeLatitude: 55.95 }],
    ['a home with no coordinates', { homePostcode: 'EH1 1BB', homeLatitude: null }],
  ])('sends nothing with %s', (_label, settings) => {
    const { result, homeWrites } = draw({ settings });
    commit(result, 30);
    expect(homeWrites.saveRadius).not.toHaveBeenCalled();
    expect(result.current.radiusSaving).toBe(false);
  });

  it('does nothing more when there is nothing to send', () => {
    const { result, setSettings } = draw({ next: null });
    act(() => { result.current.setRadiusError(true); });
    commit(result, 30);
    expect(result.current).toMatchObject({ radiusSaving: false, radiusError: true });
    expect(setSettings).not.toHaveBeenCalled();
  });

  it('sends through the writer it is handed, when handed one', () => {
    const { result, homeWrites } = draw();
    commit(result, 30, homeWrites.saveRadiusOnLeave);
    expect(homeWrites.saveRadiusOnLeave).toHaveBeenCalledExactlyOnceWith(30);
    expect(homeWrites.saveRadius).not.toHaveBeenCalled();
  });

  it('is busy, and free of the old error, while a save is out', () => {
    const { result, homeWrites } = draw();
    act(() => { result.current.setRadiusError(true); });
    commit(result, 30);
    expect(homeWrites.saveRadius).toHaveBeenCalledExactlyOnceWith(30);
    expect(result.current).toMatchObject({ radiusSaving: true, radiusError: false });
  });

  it('takes the server’s radius, keeps the place name and keeps a stamped home’s drive times', async () => {
    const {
      result, setSettings, setDriveTimesPostcode, next,
    } = draw();
    commit(result, 30);
    await settle(() => next.resolve({ localRadiusMiles: 32, driveTimesCalculatedAt: 'stamp' }));
    expect(result.current).toMatchObject({ radius: 32, radiusSaving: false });
    expect(merged(setSettings, HOME)).toEqual({
      ...HOME, localRadiusMiles: 32, driveTimesCalculatedAt: 'stamp',
    });
    expect(setDriveTimesPostcode).not.toHaveBeenCalled();
  });

  it('takes a place name the answer does carry, and forgets drive times it finds gone', async () => {
    const {
      result, setSettings, setDriveTimesPostcode, next,
    } = draw();
    commit(result, 30);
    await settle(() => next.resolve({ homePlaceName: 'Leith' }));
    expect(merged(setSettings, HOME)).toMatchObject({ homePlaceName: 'Leith', driveTimesCalculatedAt: null });
    expect(setDriveTimesPostcode).toHaveBeenCalledExactlyOnceWith(null);
    expect(result.current.radius).toBeNull();
  });

  it('stops at an answer overtaken before it was sent', async () => {
    const {
      result, setSettings, setDriveTimesPostcode, next,
    } = draw();
    commit(result, 30);
    await settle(() => next.resolve(null));
    expect(setSettings).not.toHaveBeenCalled();
    expect(setDriveTimesPostcode).not.toHaveBeenCalled();
    expect(result.current.radiusSaving).toBe(false);
  });

  it('leaves the slider and the busy state to a newer save', async () => {
    const { result, setSettings, next } = draw({ next: write(false) });
    commit(result, 30);
    await settle(() => next.resolve({ localRadiusMiles: 32 }));
    expect(setSettings).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ radius: null, radiusSaving: true });
  });

  it.each([
    [true, { radiusError: true, radiusSaving: false }],
    [false, { radiusError: false, radiusSaving: true }],
  ])('a failure, latest=%s', async (latest, expected) => {
    const { result, next } = draw({ next: write(latest) });
    commit(result, 30);
    await settle(() => next.reject(new Error('down')));
    expect(result.current).toMatchObject(expected);
  });
});
