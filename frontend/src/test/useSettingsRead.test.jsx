import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import useSettingsRead from '../hooks/useSettingsRead.js';
import { getSettings } from '../api/settingsApi';

vi.mock('../api/settingsApi', () => ({ getSettings: vi.fn() }));

/** Every writer spied on, each stable across renders as the hook requires. */
function options(overrides = {}) {
  return {
    setSettings: vi.fn(),
    marketingSavingRef: { current: false },
    setMarketingOptIn: vi.fn(),
    setPostcode: vi.fn(),
    setRadius: vi.fn(),
    homeWrites: { load: vi.fn() },
    setDriveTimesPostcode: vi.fn(),
    ...overrides,
  };
}

const run = async (opts) => {
  const view = renderHook(() => useSettingsRead(opts));
  await waitFor(() => expect(view.result.current).toBe(false));
  return view;
};

describe('useSettingsRead', () => {
  beforeEach(() => { getSettings.mockReset(); });

  it('seeds a home with drive times, and reports the answer', async () => {
    const data = {
      homePostcode: 'EH1 1BB', localRadiusMiles: 36, marketingEmailOptIn: true,
      driveTimesCalculatedAt: '2026-04-01T10:00:00Z',
    };
    getSettings.mockResolvedValue(data);
    const report = vi.fn();
    const opts = options({ startSettingsRead: vi.fn(() => report) });

    await run(opts);

    expect(opts.setSettings).toHaveBeenCalledExactlyOnceWith(data);
    expect(opts.setMarketingOptIn).toHaveBeenCalledExactlyOnceWith(true);
    expect(opts.setPostcode).toHaveBeenCalledExactlyOnceWith('EH1 1BB');
    expect(opts.setRadius).toHaveBeenCalledExactlyOnceWith(36);
    expect(opts.homeWrites.load).toHaveBeenCalledExactlyOnceWith(data);
    expect(opts.setDriveTimesPostcode).toHaveBeenCalledExactlyOnceWith('EH1 1BB');
    expect(report).toHaveBeenCalledExactlyOnceWith(data);
  });

  it('leaves the field and the drive times alone with no home, and a consent box mid-save', async () => {
    getSettings.mockResolvedValue({ driveTimesCalculatedAt: '2026-04-01T10:00:00Z' });
    const opts = options({ marketingSavingRef: { current: true } });

    await run(opts);

    expect(opts.setPostcode).not.toHaveBeenCalled();
    expect(opts.setDriveTimesPostcode).not.toHaveBeenCalled();
    expect(opts.setMarketingOptIn).not.toHaveBeenCalled();
    expect(opts.setRadius).toHaveBeenCalledExactlyOnceWith(22);
  });

  it('stops loading and reports nothing when the read fails, and reads only once', async () => {
    getSettings.mockImplementation(async () => { throw new Error('502'); });
    const report = vi.fn();
    const opts = options({ startSettingsRead: () => report });

    const view = await run(opts);
    await act(async () => view.rerender());

    expect(opts.setSettings).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
    expect(getSettings).toHaveBeenCalledTimes(1);
  });
});
