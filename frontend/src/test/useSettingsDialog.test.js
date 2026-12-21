import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSettingsDialog } from '../hooks/useSettingsDialog.js';

/**
 * `useSettingsDialog` (shell-app-split-plan.md, step A6): the settings dialog's open flag, its field, its focus
 * fallback, the sub-region save counter and the chunk warm-up. The chunk module is mocked, so the warm-up is a spy.
 */

vi.mock('../utils/settingsModalChunk.js', () => ({ warmSettingsModal: vi.fn() }));

import { warmSettingsModal } from '../utils/settingsModalChunk.js';

const mount = (initial = {}) => renderHook(
  (props) => useSettingsDialog(props),
  { initialProps: { streamsReady: false, refresh: vi.fn(), ...initial } },
);

beforeEach(() => {
  warmSettingsModal.mockClear();
});

describe('useSettingsDialog — what the dialog starts as', () => {
  it('is closed', () => {
    const { result } = mount();

    expect(result.current.settingsOpen).toBe(false);
  });

  it('lands on no field', () => {
    const { result } = mount();

    expect(result.current.settingsFocus).toBe(null);
  });

  it('has no focus fallback', () => {
    const { result } = mount();

    expect(result.current.settingsReturnFocus).toBe(null);
  });

  it('starts the sub-region counter at 0', () => {
    const { result } = mount();

    expect(result.current.subRegionsVersion).toBe(0);
  });
});

describe('useSettingsDialog — the doors', () => {
  const successor = () => null;

  it('the cog opens the dialog', () => {
    const { result } = mount();

    act(() => { result.current.openSettings(); });

    expect(result.current.settingsOpen).toBe(true);
  });

  it('the cog lands on no field', () => {
    const { result } = mount();

    act(() => { result.current.openSettings(); });

    expect(result.current.settingsFocus).toBe(null);
  });

  it('the postcode nudge opens the dialog', () => {
    const { result } = mount();

    act(() => { result.current.openPostcodeSettings(successor); });

    expect(result.current.settingsOpen).toBe(true);
  });

  it('the postcode nudge lands on the postcode field', () => {
    const { result } = mount();

    act(() => { result.current.openPostcodeSettings(successor); });

    expect(result.current.settingsFocus).toBe('postcode');
  });

  it('the postcode nudge records its successor', () => {
    const { result } = mount();

    act(() => { result.current.openPostcodeSettings(successor); });

    expect(result.current.settingsReturnFocus).toBe(successor);
  });

  it('the postcode nudge records no successor when given a value that is not a function', () => {
    const { result } = mount();

    act(() => { result.current.openPostcodeSettings('#postcode'); });

    expect(result.current.settingsReturnFocus).toBe(null);
  });

  it('the postcode nudge records no successor when given none', () => {
    const { result } = mount();

    act(() => { result.current.openPostcodeSettings(); });

    expect(result.current.settingsReturnFocus).toBe(null);
  });

  it('the Map\'s home control opens the dialog', () => {
    const { result } = mount();

    act(() => { result.current.openHomeSettings(); });

    expect(result.current.settingsOpen).toBe(true);
  });

  it('the Map\'s home control lands on the postcode field', () => {
    const { result } = mount();

    act(() => { result.current.openHomeSettings(); });

    expect(result.current.settingsFocus).toBe('postcode');
  });

  it('the Map\'s home control leaves the focus fallback as it was', () => {
    const { result } = mount();
    act(() => { result.current.openPostcodeSettings(successor); });

    act(() => { result.current.openHomeSettings(); });

    expect(result.current.settingsReturnFocus).toBe(successor);
  });

  it('the Map\'s sub-region buttons open the dialog', () => {
    const { result } = mount();

    act(() => { result.current.openSubRegionsSettings(successor); });

    expect(result.current.settingsOpen).toBe(true);
  });

  it('the Map\'s sub-region buttons land on the sub-region picker', () => {
    const { result } = mount();

    act(() => { result.current.openSubRegionsSettings(successor); });

    expect(result.current.settingsFocus).toBe('subRegions');
  });

  it('the Map\'s sub-region buttons record their successor', () => {
    const { result } = mount();

    act(() => { result.current.openSubRegionsSettings(successor); });

    expect(result.current.settingsReturnFocus).toBe(successor);
  });

  it('the Map\'s sub-region buttons record no successor when given a value that is not a function', () => {
    const { result } = mount();

    act(() => { result.current.openSubRegionsSettings({}); });

    expect(result.current.settingsReturnFocus).toBe(null);
  });

  it('the Map\'s sub-region buttons record no successor when given none', () => {
    const { result } = mount();

    act(() => { result.current.openSubRegionsSettings(); });

    expect(result.current.settingsReturnFocus).toBe(null);
  });
});

describe('useSettingsDialog — closing', () => {
  const successor = () => null;

  it('closes the dialog opened from the cog', () => {
    const { result } = mount();
    act(() => { result.current.openSettings(); });

    act(() => { result.current.closeSettings(); });

    expect(result.current.settingsOpen).toBe(false);
  });

  it('clears the field the dialog landed on', () => {
    const { result } = mount();
    act(() => { result.current.openPostcodeSettings(successor); });

    act(() => { result.current.closeSettings(); });

    expect(result.current.settingsFocus).toBe(null);
  });

  it('closes a dialog that only has a field to land on', () => {
    const { result } = mount();
    act(() => { result.current.openHomeSettings(); });

    act(() => { result.current.closeSettings(); });

    expect(result.current.settingsOpen).toBe(false);
  });

  it('clears the focus fallback, so a later open cannot inherit it', () => {
    const { result } = mount();
    act(() => { result.current.openSubRegionsSettings(successor); });

    act(() => { result.current.closeSettings(); });

    expect(result.current.settingsReturnFocus).toBe(null);
  });

  it('leaves the sub-region counter alone', () => {
    const { result } = mount();
    act(() => { result.current.handleSubRegionsSaved(); });

    act(() => { result.current.closeSettings(); });

    expect(result.current.subRegionsVersion).toBe(1);
  });
});

describe('useSettingsDialog — a sub-region save', () => {
  it('moves the counter from 0 to 1', () => {
    const { result } = mount();

    act(() => { result.current.handleSubRegionsSaved(); });

    expect(result.current.subRegionsVersion).toBe(1);
  });

  it('moves the counter on by one for each save', () => {
    const { result } = mount();
    act(() => { result.current.handleSubRegionsSaved(); });

    act(() => { result.current.handleSubRegionsSaved(); });

    expect(result.current.subRegionsVersion).toBe(2);
  });

  it('reloads the forecasts once', () => {
    const refresh = vi.fn();
    const { result } = mount({ refresh });

    act(() => { result.current.handleSubRegionsSaved(); });

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('reloads through the newest refresh after it changes', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = mount({ refresh: first });
    rerender({ streamsReady: false, refresh: second });

    act(() => { result.current.handleSubRegionsSaved(); });

    expect(second).toHaveBeenCalledTimes(1);
  });

  it('no longer reloads through the old refresh after it changes', () => {
    const first = vi.fn();
    const { result, rerender } = mount({ refresh: first });
    rerender({ streamsReady: false, refresh: vi.fn() });

    act(() => { result.current.handleSubRegionsSaved(); });

    expect(first).toHaveBeenCalledTimes(0);
  });

  it('keeps one handler while refresh does not change', () => {
    const refresh = vi.fn();
    const { result, rerender } = mount({ refresh });
    const before = result.current.handleSubRegionsSaved;

    act(() => { result.current.openSettings(); });
    rerender({ streamsReady: false, refresh });

    expect(result.current.handleSubRegionsSaved).toBe(before);
  });

  it('makes a new handler when refresh changes', () => {
    const { result, rerender } = mount();
    const before = result.current.handleSubRegionsSaved;

    rerender({ streamsReady: false, refresh: vi.fn() });

    expect(result.current.handleSubRegionsSaved).not.toBe(before);
  });
});

describe('useSettingsDialog — handler identities', () => {
  it('keeps the sub-region door across a state change', () => {
    const { result } = mount();
    const before = result.current.openSubRegionsSettings;

    act(() => { result.current.openSettings(); });

    expect(result.current.openSubRegionsSettings).toBe(before);
  });

  it('keeps the sub-region door when refresh changes', () => {
    const { result, rerender } = mount();
    const before = result.current.openSubRegionsSettings;

    rerender({ streamsReady: false, refresh: vi.fn() });

    expect(result.current.openSubRegionsSettings).toBe(before);
  });

  it.each(['openSettings', 'openPostcodeSettings', 'openHomeSettings', 'closeSettings'])(
    're-creates %s on every render, as the inline handler it replaced was',
    (name) => {
      const refresh = vi.fn();
      const { result, rerender } = mount({ refresh });
      const before = result.current[name];

      rerender({ streamsReady: false, refresh });

      expect(result.current[name]).not.toBe(before);
    },
  );
});

describe('useSettingsDialog — warming the chunk', () => {
  it('does not warm it before the page is idle', () => {
    mount({ streamsReady: false });

    expect(warmSettingsModal).toHaveBeenCalledTimes(0);
  });

  it('warms it once when the page is idle at mount', () => {
    mount({ streamsReady: true });

    expect(warmSettingsModal).toHaveBeenCalledTimes(1);
  });

  it('warms it once when the page becomes idle', () => {
    const refresh = vi.fn();
    const { rerender } = mount({ streamsReady: false, refresh });

    rerender({ streamsReady: true, refresh });

    expect(warmSettingsModal).toHaveBeenCalledTimes(1);
  });

  it('does not warm it again on later renders', () => {
    const refresh = vi.fn();
    const { rerender, result } = mount({ streamsReady: true, refresh });

    act(() => { result.current.openSettings(); });
    rerender({ streamsReady: true, refresh });

    expect(warmSettingsModal).toHaveBeenCalledTimes(1);
  });

  it('does not warm it again when only refresh changes', () => {
    const { rerender } = mount({ streamsReady: true });

    rerender({ streamsReady: true, refresh: vi.fn() });

    expect(warmSettingsModal).toHaveBeenCalledTimes(1);
  });

  it('warms it with no arguments', () => {
    mount({ streamsReady: true });

    expect(warmSettingsModal).toHaveBeenCalledWith();
  });
});
