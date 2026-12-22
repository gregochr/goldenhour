import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useState } from 'react';
import useAskSheet from '../hooks/useAskSheet.js';
import { startAskTypeahead } from '../utils/askTypeahead.js';

vi.mock('../utils/askTypeahead.js', () => ({ startAskTypeahead: vi.fn() }));

/**
 * `useAskSheet` (shell-app-split-plan.md W9b) against a shell-like owner of the open state: the releases, the latch
 * and the two handlers. The shell-level behaviour is `AskShellEntry.test.jsx`.
 */
let shell;

function renderSheet(initial = {}) {
  return renderHook(
    ({ askEntry, askLocked }) => {
      const [askSheetOpen, setAskSheetOpen] = useState(false);
      const sheet = useAskSheet({
        askSheetOpen, setAskSheetOpen, askEntry, askLocked, shellRef: { current: shell },
      });
      return { ...sheet, askSheetOpen };
    },
    { initialProps: { askEntry: 'bar', askLocked: false, ...initial } },
  );
}

beforeEach(() => {
  document.body.innerHTML = '';
  shell = document.body.appendChild(document.createElement('div'));
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('useAskSheet', () => {
  it('starts closed, with nothing fetched', () => {
    const { result } = renderSheet();
    expect(result.current).toMatchObject({ askSheetShown: false, askSheetLoaded: false });
  });

  it('opens, starting the typeahead once, and latches the sheet as loaded', () => {
    const { result } = renderSheet();
    act(() => result.current.openAskSheet());
    expect(result.current).toMatchObject({ askSheetShown: true, askSheetLoaded: true });
    expect(startAskTypeahead).toHaveBeenCalledTimes(1);
  });

  it('stays loaded when it is closed, so a close is not an unmount', () => {
    const { result } = renderSheet();
    act(() => result.current.openAskSheet());
    act(() => result.current.closeAskSheet());
    expect(result.current).toMatchObject({ askSheetOpen: false, askSheetShown: false, askSheetLoaded: true });
  });

  it('lets go of both the intent and the latch in the render the entry goes', () => {
    const { result, rerender } = renderSheet();
    act(() => result.current.openAskSheet());

    rerender({ askEntry: null, askLocked: false });
    expect(result.current).toMatchObject({ askSheetOpen: false, askSheetShown: false, askSheetLoaded: false });

    rerender({ askEntry: 'field', askLocked: false });
    expect(result.current).toMatchObject({ askSheetOpen: false, askSheetShown: false, askSheetLoaded: false });
  });

  it('is kept when one entry replaces another', () => {
    const { result, rerender } = renderSheet();
    act(() => result.current.openAskSheet());
    rerender({ askEntry: 'field', askLocked: false });
    expect(result.current).toMatchObject({ askSheetShown: true, askSheetLoaded: true });
  });

  it('refuses a locked reader, and starts no typeahead', () => {
    const { result } = renderSheet({ askLocked: true });
    act(() => result.current.openAskSheet());
    expect(result.current.askSheetOpen).toBe(false);
    expect(startAskTypeahead).not.toHaveBeenCalled();
  });

  it('refuses over a dialog outside the shell, and starts no typeahead', () => {
    const foreign = document.body.appendChild(document.createElement('div'));
    foreign.setAttribute('role', 'dialog');
    const { result } = renderSheet();
    act(() => result.current.openAskSheet());
    expect(result.current.askSheetOpen).toBe(false);
    expect(startAskTypeahead).not.toHaveBeenCalled();
  });
});
