import {
  describe, it, expect, afterEach,
} from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import useAskDock from '../hooks/useAskDock.js';

/**
 * `useAskDock` (shell-app-split-plan.md W9c): the release, which occupant holds the docked column, the offer to the Map
 * and the quiet return. The shell-level behaviour is `AskShellDock.test.jsx` and `GuideShell.test.jsx`.
 */
const NO_GUIDE = { open: false, presentation: null, lastClose: { restoreFocus: true, doorInDock: false } };
const DOCKED = { ...NO_GUIDE, open: true, presentation: 'docked' };

/** What each commit held, read in a layout effect: a render React threw away never appears here. */
let commits;

afterEach(cleanup);

function renderDock(initial = {}) {
  commits = [];
  const start = {
    askDockEntry: 'dock-field', askDocked: true, operationsShown: false, guide: NO_GUIDE, askSurface: 'wide',
    mapOpen: false, shellRef: { current: null }, ...initial,
  };
  const hook = renderHook((props) => {
    const dock = useAskDock(props);
    useLayoutEffect(() => {
      commits.push({ shown: Boolean(dock.askDockShown), quiet: Boolean(dock.dockQuiet) });
    });
    return dock;
  }, { initialProps: start });
  let props = start;
  return {
    ...hook,
    change: (next) => { props = { ...props, ...next }; hook.rerender(props); },
    open: (value = true) => act(() => hook.result.current.setAskDockOpen(value)),
  };
}

/** A dock the reader opened and the docked guide then took over. */
function renderUnderGuide() {
  const dock = renderDock();
  dock.open();
  dock.change({ guide: DOCKED });
  commits.length = 0;
  return dock;
}

const closedGuide = (lastClose) => ({ ...NO_GUIDE, lastClose: { restoreFocus: true, doorInDock: false, ...lastClose } });

describe('useAskDock', () => {
  it('starts closed, and shows and offers the dock once it is opened', () => {
    const { result, open } = renderDock();
    expect(result.current.askDockShown).toBeFalsy();
    expect(result.current.askPlaceSlot).toMatchObject({ dockShown: false, band: 'wide' });

    open();

    expect(result.current.askDockShown).toBeTruthy();
    expect(result.current.askPlaceSlot).toMatchObject({ dockShown: true, band: 'wide' });
  });

  it('is not there when the entry comes back after going', () => {
    const { result, open, change } = renderDock();
    open();
    change({ askDockEntry: null });
    change({ askDockEntry: 'dock-field' });
    expect(result.current.askDockShown).toBeFalsy();
  });

  it.each([
    ['the guide is not open', { guide: { ...DOCKED, open: false } }],
    ['the guide is a dialog', { guide: { ...DOCKED, presentation: 'dialog' } }],
    ['the band has no dock', { guide: DOCKED, askDocked: false }],
    ['Operations is up', { guide: DOCKED, operationsShown: true }],
  ])('gives the guide no column when %s', (_name, next) => {
    const { result, change } = renderDock();
    change(next);
    expect(result.current.guideDockShown).toBe(false);
  });

  it('hides an open dock under the docked guide, withdraws the offer, and brings both back', () => {
    const { result, change } = renderUnderGuide();
    expect(result.current.guideDockShown).toBe(true);
    expect(result.current.askDockShown).toBeFalsy();
    expect(result.current.askPlaceSlot.dockShown).toBe(false);

    change({ guide: closedGuide() });

    expect(result.current.askDockShown).toBeTruthy();
    expect(result.current.askPlaceSlot.dockShown).toBe(true);
  });

  it('is quiet in the very commit that brings the dock back, never one later', () => {
    const { change } = renderUnderGuide();
    change({ guide: closedGuide() });
    expect(commits.filter((c) => c.shown)).not.toEqual([]);
    expect(commits.filter((c) => c.shown && !c.quiet)).toEqual([]);
  });

  it.each([
    ['the close did not restore focus', { restoreFocus: false }],
    ['the guide was opened from inside the dock', { doorInDock: true }],
  ])('comes back to its field as usual when %s', (_name, lastClose) => {
    const { result, change } = renderUnderGuide();
    change({ guide: closedGuide(lastClose) });
    expect(result.current.askDockShown).toBeTruthy();
    expect(result.current.dockQuiet).toBeFalsy();
  });

  it('is not quiet for a dock that was never open', () => {
    const { result, change } = renderDock();
    change({ guide: DOCKED });
    change({ guide: closedGuide() });
    expect(result.current.dockQuiet).toBeFalsy();
  });

  it('lets the quiet go when the dock is closed, so the next opening takes focus', () => {
    const { result, change, open } = renderUnderGuide();
    change({ guide: closedGuide() });
    open(false);
    expect(result.current.dockQuiet).toBe(false);
    open();
    expect(result.current.dockQuiet).toBe(false);
  });
});

describe('useAskDock: the column it hands the shell', () => {
  it.each([
    ['nothing is docked', {}, false],
    ['the guide is docked', { guide: DOCKED }, true],
  ])('makes a row or not when %s', (_name, over, row) => {
    const { result } = renderDock(over);

    expect(Boolean(result.current.dockedRow)).toBe(row);
    expect(result.current.dockEdge).toBe(0);
  });
});
