import { Profiler } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePostcodePrompt } from '../hooks/usePostcodePrompt.js';
import { markPostcodePromptDismissed } from '../api/settingsApi.js';

vi.mock('../api/settingsApi.js', () => ({ markPostcodePromptDismissed: vi.fn() }));

/** Props that make the prompt eligible: due, not suppressed, not rewound, no foreign modal. */
function eligibleProps(overrides = {}) {
  return {
    postcodePromptDue: true,
    postcodePromptSuppressed: false,
    suppressPostcodePrompt: vi.fn(),
    rewind: null,
    homeSaved: vi.fn(),
    startSettingsRead: vi.fn(() => vi.fn()),
    ...overrides,
  };
}

function mount(overrides = {}) {
  return renderHook((props) => usePostcodePrompt(props), { initialProps: eligibleProps(overrides) });
}

let foreignDialog = null;

/** A dialog the shell or Ask would own: invisible to the hook's props, visible to the DOM. */
function openForeignDialog() {
  foreignDialog = document.createElement('div');
  foreignDialog.setAttribute('role', 'dialog');
  foreignDialog.setAttribute('aria-modal', 'true');
  document.body.appendChild(foreignDialog);
}

async function closeForeignDialog() {
  foreignDialog.remove();
  foreignDialog = null;
  await act(async () => { await Promise.resolve(); });
}

describe('usePostcodePrompt', () => {
  beforeEach(() => {
    markPostcodePromptDismissed.mockReset().mockResolvedValue({ postcodePromptDue: false });
  });

  afterEach(() => {
    foreignDialog?.remove();
    foreignDialog = null;
  });

  describe('whether the prompt shows', () => {
    it('shows when the server says it is due and nothing else blocks it', () => {
      const { result } = mount();
      expect(result.current.showPostcodePrompt).toBe(true);
    });

    it('stays hidden when the server does not say it is due', () => {
      const { result } = mount({ postcodePromptDue: false });
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('stays hidden while the flag is still unknown', () => {
      const { result } = mount({ postcodePromptDue: undefined });
      expect(result.current.showPostcodePrompt).toBeFalsy();
    });

    it('stays hidden after the reader said not now this page session', () => {
      const { result } = mount({ postcodePromptSuppressed: true });
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('stays hidden for a rewound admin', () => {
      const { result } = mount({ rewind: { at: '2026-12-01T08:00:00Z' } });
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('stays hidden while a foreign modal dialog is open at mount', () => {
      openForeignDialog();
      const { result } = mount();
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('shows once the foreign modal that held it back closes', async () => {
      openForeignDialog();
      const { result } = mount();
      await closeForeignDialog();
      expect(result.current.showPostcodePrompt).toBe(true);
    });

    it('shows once a later settings read raises the flag', () => {
      const { result, rerender } = mount({ postcodePromptDue: false });
      rerender(eligibleProps({ postcodePromptDue: true }));
      expect(result.current.showPostcodePrompt).toBe(true);
    });
  });

  describe('the latch', () => {
    it('keeps the prompt up when the server flag drops while it is showing', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      rerender({ ...props, postcodePromptDue: false });
      expect(result.current.showPostcodePrompt).toBe(true);
    });

    it('keeps the prompt up when the suppression flag rises while it is showing', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      rerender({ ...props, postcodePromptSuppressed: true });
      expect(result.current.showPostcodePrompt).toBe(true);
    });

    it('keeps the prompt up when a rewind starts while it is showing', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      rerender({ ...props, rewind: { at: '2026-12-01T08:00:00Z' } });
      expect(result.current.showPostcodePrompt).toBe(true);
    });

    it('keeps the prompt up when a foreign modal opens while it is showing', async () => {
      const { result } = mount();
      await act(async () => {
        openForeignDialog();
        await Promise.resolve();
      });
      expect(result.current.showPostcodePrompt).toBe(true);
    });

    it('does not latch while the prompt has never been eligible', () => {
      const props = eligibleProps({ postcodePromptSuppressed: true });
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      rerender({ ...props, postcodePromptSuppressed: false, postcodePromptDue: false });
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('commits once and runs the render body twice when the prompt is eligible at mount', () => {
      let bodyRuns = 0;
      let commits = 0;
      renderHook(
        (props) => {
          bodyRuns += 1;
          return usePostcodePrompt(props);
        },
        {
          initialProps: eligibleProps(),
          wrapper: ({ children }) => <Profiler id="p" onRender={() => { commits += 1; }}>{children}</Profiler>,
        },
      );
      expect({ bodyRuns, commits }).toEqual({ bodyRuns: 2, commits: 1 });
    });

    it('commits once and runs the render body once when the prompt is not eligible at mount', () => {
      let bodyRuns = 0;
      let commits = 0;
      renderHook(
        (props) => {
          bodyRuns += 1;
          return usePostcodePrompt(props);
        },
        {
          initialProps: eligibleProps({ postcodePromptDue: false }),
          wrapper: ({ children }) => <Profiler id="p" onRender={() => { commits += 1; }}>{children}</Profiler>,
        },
      );
      expect({ bodyRuns, commits }).toEqual({ bodyRuns: 1, commits: 1 });
    });

    it('adds no render once the latch is set and the props repeat', () => {
      let bodyRuns = 0;
      const props = eligibleProps();
      const { rerender } = renderHook(
        (p) => {
          bodyRuns += 1;
          return usePostcodePrompt(p);
        },
        { initialProps: props },
      );
      rerender(props);
      expect(bodyRuns).toBe(3);
    });
  });

  describe('Save', () => {
    it('hands the saved settings to homeSaved untouched', () => {
      const props = eligibleProps();
      const { result } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      const updated = { homePostcode: 'NE61 1AA' };
      act(() => result.current.handlePromptSaved(updated));
      expect(props.homeSaved).toHaveBeenCalledTimes(1);
      expect(props.homeSaved).toHaveBeenCalledWith(updated);
    });

    it('hides the prompt', () => {
      const { result } = mount();
      act(() => result.current.handlePromptSaved({}));
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('keeps the prompt hidden although every condition still qualifies', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      act(() => result.current.handlePromptSaved({}));
      rerender({ ...props });
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('does not mark the prompt dismissed on the server', () => {
      const { result } = mount();
      act(() => result.current.handlePromptSaved({}));
      expect(markPostcodePromptDismissed).not.toHaveBeenCalled();
    });
  });

  describe('Not now', () => {
    it('suppresses the prompt for the page session before the request goes out', async () => {
      const order = [];
      const props = eligibleProps({
        suppressPostcodePrompt: vi.fn(() => order.push('suppress')),
        startSettingsRead: vi.fn(() => { order.push('start'); return vi.fn(); }),
      });
      markPostcodePromptDismissed.mockImplementation(async () => { order.push('request'); return {}; });
      const { result } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(order).toEqual(['suppress', 'start', 'request']);
    });

    it('numbers the read once, as asked', async () => {
      const props = eligibleProps();
      const { result } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(props.startSettingsRead).toHaveBeenCalledTimes(1);
      expect(props.startSettingsRead).toHaveBeenCalledWith();
    });

    it('reports the dismissal answer through the numbered reporter', async () => {
      const report = vi.fn();
      const props = eligibleProps({ startSettingsRead: vi.fn(() => report) });
      const answer = { postcodePromptDue: false, homePostcode: null };
      markPostcodePromptDismissed.mockResolvedValue(answer);
      const { result } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(report).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledWith(answer);
    });

    it('asks the server to mark the prompt dismissed exactly once', async () => {
      const { result } = mount();
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(markPostcodePromptDismissed).toHaveBeenCalledTimes(1);
      expect(markPostcodePromptDismissed).toHaveBeenCalledWith();
    });

    it('hides the prompt once the answer lands', async () => {
      const { result } = mount();
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('keeps the prompt up until the answer lands', async () => {
      let release;
      markPostcodePromptDismissed.mockReturnValue(new Promise((resolve) => { release = resolve; }));
      const { result } = mount();
      let pending;
      act(() => { pending = result.current.handlePromptNotNow(); });
      expect(result.current.showPostcodePrompt).toBe(true);
      await act(async () => { release({}); await pending; });
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('hides the prompt when the request fails', async () => {
      markPostcodePromptDismissed.mockRejectedValue(new Error('503'));
      const { result } = mount();
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(result.current.showPostcodePrompt).toBe(false);
    });

    it('reports nothing when the request fails', async () => {
      const report = vi.fn();
      const props = eligibleProps({ startSettingsRead: vi.fn(() => report) });
      markPostcodePromptDismissed.mockRejectedValue(new Error('503'));
      const { result } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(report).not.toHaveBeenCalled();
    });

    it('still suppresses the prompt for the page session when the request fails', async () => {
      const props = eligibleProps();
      markPostcodePromptDismissed.mockRejectedValue(new Error('503'));
      const { result } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(props.suppressPostcodePrompt).toHaveBeenCalledTimes(1);
    });

    it('does not apply the answer to the home settings through homeSaved', async () => {
      const props = eligibleProps();
      const { result } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(props.homeSaved).not.toHaveBeenCalled();
    });
  });

  describe('handler identity', () => {
    it('returns exactly the three members', () => {
      const { result } = mount();
      expect(Object.keys(result.current).sort()).toEqual([
        'handlePromptNotNow', 'handlePromptSaved', 'showPostcodePrompt',
      ]);
    });

    it('keeps Save stable across a re-render with the same inputs', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      const first = result.current.handlePromptSaved;
      rerender({ ...props, postcodePromptDue: false });
      expect(result.current.handlePromptSaved).toBe(first);
    });

    it('keeps Not now stable across a re-render with the same inputs', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      const first = result.current.handlePromptNotNow;
      rerender({ ...props, postcodePromptDue: false });
      expect(result.current.handlePromptNotNow).toBe(first);
    });

    it('keeps both handlers stable across the latch and a dismissal', async () => {
      const { result } = mount();
      const { handlePromptSaved, handlePromptNotNow } = result.current;
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(result.current.handlePromptSaved).toBe(handlePromptSaved);
      expect(result.current.handlePromptNotNow).toBe(handlePromptNotNow);
    });

    it('renews Save when homeSaved changes', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      const first = result.current.handlePromptSaved;
      rerender({ ...props, homeSaved: vi.fn() });
      expect(result.current.handlePromptSaved).not.toBe(first);
    });

    it('calls the newest homeSaved from Save after it changes', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      const newer = vi.fn();
      rerender({ ...props, homeSaved: newer });
      act(() => result.current.handlePromptSaved({ a: 1 }));
      expect(newer).toHaveBeenCalledWith({ a: 1 });
      expect(props.homeSaved).not.toHaveBeenCalled();
    });

    it('renews Not now when startSettingsRead changes', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      const first = result.current.handlePromptNotNow;
      rerender({ ...props, startSettingsRead: vi.fn(() => vi.fn()) });
      expect(result.current.handlePromptNotNow).not.toBe(first);
    });

    it('renews Not now when suppressPostcodePrompt changes', () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      const first = result.current.handlePromptNotNow;
      rerender({ ...props, suppressPostcodePrompt: vi.fn() });
      expect(result.current.handlePromptNotNow).not.toBe(first);
    });

    it('calls the newest startSettingsRead and suppressPostcodePrompt from Not now', async () => {
      const props = eligibleProps();
      const { result, rerender } = renderHook((p) => usePostcodePrompt(p), { initialProps: props });
      const newer = eligibleProps();
      rerender({ ...props, startSettingsRead: newer.startSettingsRead, suppressPostcodePrompt: newer.suppressPostcodePrompt });
      await act(async () => { await result.current.handlePromptNotNow(); });
      expect(newer.suppressPostcodePrompt).toHaveBeenCalledTimes(1);
      expect(newer.startSettingsRead).toHaveBeenCalledTimes(1);
      expect(props.suppressPostcodePrompt).not.toHaveBeenCalled();
      expect(props.startSettingsRead).not.toHaveBeenCalled();
    });
  });
});
