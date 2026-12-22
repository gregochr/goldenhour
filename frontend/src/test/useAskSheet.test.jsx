import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import useAskSheet from '../hooks/useAskSheet.js';
import { startAskTypeahead } from '../utils/askTypeahead.js';

vi.mock('../utils/askTypeahead.js', () => ({ startAskTypeahead: vi.fn() }));

/**
 * `useAskSheet` (shell-app-split-plan.md W9b) against a shell-like owner of the open state: the releases, the latch
 * and the two handlers. The shell-level behaviour is `AskShellEntry.test.jsx`.
 */
let shell;
/** What each commit held, read in a layout effect: a render React threw away never appears here. */
let commits;

function renderSheet(initial = {}) {
  return renderHook(
    ({ askEntry, askLocked }) => {
      const [askSheetOpen, setAskSheetOpen] = useState(false);
      const sheet = useAskSheet({
        askSheetOpen, setAskSheetOpen, askEntry, askLocked, shellRef: { current: shell },
      });
      useLayoutEffect(() => {
        commits.push({
          askEntry, open: askSheetOpen, shown: sheet.askSheetShown, loaded: sheet.askSheetLoaded,
        });
      });
      return { ...sheet, askSheetOpen };
    },
    { initialProps: { askEntry: 'bar', askLocked: false, ...initial } },
  );
}

/** A hook whose sheet the reader has opened, on the phone bar. */
function renderOpened() {
  const hook = renderSheet();
  act(() => hook.result.current.openAskSheet());
  return hook;
}

/** Presses open and asserts that nothing happened, the typeahead included. */
function expectRefused(result) {
  act(() => result.current.openAskSheet());
  expect(result.current.askSheetOpen).toBe(false);
  expect(startAskTypeahead).not.toHaveBeenCalled();
}

beforeEach(() => {
  document.body.innerHTML = '';
  commits = [];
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
    const { result } = renderOpened();
    expect(result.current).toMatchObject({ askSheetShown: true, askSheetLoaded: true });
    expect(startAskTypeahead).toHaveBeenCalledTimes(1);
  });

  it('starts no second typeahead for a sheet that is already open', () => {
    const { result } = renderOpened();
    act(() => result.current.openAskSheet());
    expect(startAskTypeahead).toHaveBeenCalledTimes(1);
  });

  it('stays loaded when it is closed, so a close is not an unmount', () => {
    const { result } = renderOpened();
    act(() => result.current.closeAskSheet());
    expect(result.current).toMatchObject({ askSheetOpen: false, askSheetShown: false, askSheetLoaded: true });
  });

  it('lets go of both the intent and the latch in the render the entry goes', () => {
    const { result, rerender } = renderOpened();

    rerender({ askEntry: null, askLocked: false });
    expect(result.current).toMatchObject({ askSheetOpen: false, askSheetShown: false, askSheetLoaded: false });

    rerender({ askEntry: 'field', askLocked: false });
    expect(result.current).toMatchObject({ askSheetOpen: false, askSheetShown: false, askSheetLoaded: false });
  });

  it('lets go of the latch when the entry goes after the sheet was already closed', () => {
    const { result, rerender } = renderOpened();
    act(() => result.current.closeAskSheet());

    rerender({ askEntry: null, askLocked: false });
    expect(result.current.askSheetLoaded).toBe(false);
    rerender({ askEntry: 'field', askLocked: false });
    expect(result.current.askSheetLoaded).toBe(false);
  });

  it('commits no frame that shows the sheet unlatched, or holds it open or latched with no entry', () => {
    const { rerender } = renderOpened();
    rerender({ askEntry: null, askLocked: false });

    expect(commits.some((c) => c.shown)).toBe(true);
    expect(commits.filter((c) => c.shown && !c.loaded)).toEqual([]);
    expect(commits.filter((c) => c.askEntry === null && c.open)).toEqual([]);
    expect(commits.filter((c) => c.askEntry === null && c.loaded)).toEqual([]);
  });

  it('is kept when one entry replaces another', () => {
    const { result, rerender } = renderOpened();
    rerender({ askEntry: 'field', askLocked: false });
    expect(result.current).toMatchObject({ askSheetShown: true, askSheetLoaded: true });
  });

  it('refuses a locked reader, and starts no typeahead', () => {
    const { result } = renderSheet({ askLocked: true });
    expectRefused(result);
  });

  it('refuses over a dialog outside the shell, and starts no typeahead', () => {
    const foreign = document.body.appendChild(document.createElement('div'));
    foreign.setAttribute('role', 'dialog');
    const { result } = renderSheet();
    expectRefused(result);
  });
});
