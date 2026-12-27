import { useLayoutEffect } from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { act, renderHook, screen } from '@testing-library/react';
import useMapViewState from '../hooks/useMapViewState.js';
import { THIS_WEEK_HEADING_ID } from '../utils/screenSections.js';

/**
 * The map view's state hook (shell-app-split-plan.md W7a): the state, the render-phase release, the ref the shell's
 * callbacks read, the focus return when the view closes, and the screen's two focus targets. Real DOM nodes, built by
 * hand and removed after each test, pass or fail.
 */
const OPEN = { hasMapPane: true, operationsShown: false };
const VIEW = { loadTime: false, from: null };

/** What the hook returns, plus a record of every commit: a layout effect declared AFTER the hook, so it runs after it. */
function run(inputs = OPEN) {
  const commits = [];
  const view = renderHook((props) => {
    const state = useMapViewState(props);
    useLayoutEffect(() => {
      commits.push({
        mapView: state.mapView, mapOpen: state.mapOpen, refSeen: state.mapOpenRef.current,
      });
    });
    return state;
  }, { initialProps: inputs });
  return { ...view, commits };
}

/** Appends a node to the page; `afterEach` empties the page. */
function put(tag, attributes = {}, parent = document.body) {
  const node = document.createElement(tag);
  Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
  parent.appendChild(node);
  return node;
}

/** The screen's heading, as This week draws it. */
const addHeading = () => put('h2', { id: THIS_WEEK_HEADING_ID, tabindex: '-1' });
/** An opener button, as a card or a door draws it. */
const addOpener = (parent) => put('button', { type: 'button' }, parent);

/** A button elsewhere on the page, holding focus. */
function focusElsewhere() {
  const button = put('button', { type: 'button' });
  button.focus();
  return button;
}

/** Focus is on `holder`, and on neither of the two nodes a close could have moved it to. */
function expectFocusOnly(holder, opener, heading) {
  expect(opener).not.toHaveFocus();
  expect(heading).not.toHaveFocus();
  expect(holder).toHaveFocus();
}

/** Inputs under which the view cannot be open. */
const NO_VIEW_CASES = [
  ['the shell has no map pane', { hasMapPane: false, operationsShown: false }],
  ['Operations is showing', { hasMapPane: true, operationsShown: true }],
];

/** A hook run with `inputs`, with the view asked to open. */
function openUnder(inputs) {
  const hook = run(inputs);
  act(() => { hook.result.current.setMapView(VIEW); });
  return hook;
}

const open = (result) => act(() => { result.current.setMapView(VIEW); });
const close = (result) => act(() => { result.current.setMapView(null); });

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('the state a closed view starts with', () => {
  it.each([
    ['mapView', null],
    ['mapMounted', false],
    ['mapRoute', null],
    ['mapNote', null],
    ['mapOpen', false],
  ])('has %s = %j', (name, expected) => {
    const { result } = run();
    expect(result.current[name]).toBe(expected);
  });

  it('starts the open ref false', () => {
    expect(run().result.current.mapOpenRef.current).toBe(false);
  });

  it('starts the focus return in restore mode', () => {
    expect(run().result.current.mapFocusReturnRef.current).toBe('restore');
  });

  it('starts with no opener and no title', () => {
    const { result } = run();
    expect(result.current.mapFromRef.current).toBeNull();
    expect(result.current.mapTitleRef.current).toBeNull();
  });
});

describe('opening the view', () => {
  it('holds the view it was given', () => {
    const { result } = run();
    open(result);
    expect(result.current.mapView).toBe(VIEW);
  });

  it('is open when the shell has a pane and Operations is not showing', () => {
    const { result } = run();
    open(result);
    expect(result.current.mapOpen).toBe(true);
  });

  it('latches the pane as mounted on the first open', () => {
    const { result } = run();
    open(result);
    expect(result.current.mapMounted).toBe(true);
  });

  it('keeps the pane mounted once the view closes', () => {
    const { result } = run();
    open(result);
    close(result);
    expect(result.current.mapMounted).toBe(true);
  });

  it('is closed again when the view is cleared', () => {
    const { result } = run();
    open(result);
    close(result);
    expect(result.current.mapOpen).toBe(false);
  });

  it.each(NO_VIEW_CASES)('does not open the view when %s', (_, inputs) => {
    const { result } = openUnder(inputs);
    expect(result.current.mapView).toBeNull();
    expect(result.current.mapOpen).toBe(false);
  });

  it.each(NO_VIEW_CASES)('does not mount the pane when %s', (_, inputs) => {
    const { result } = openUnder(inputs);
    expect(result.current.mapMounted).toBe(false);
  });
});

describe('releasing a view whose pane is withdrawn', () => {
  it.each([
    ['the pane is withdrawn', { hasMapPane: false, operationsShown: false }],
    ['Operations opens over it', { hasMapPane: true, operationsShown: true }],
  ])('lets the view go when %s', (_, inputs) => {
    const { result, rerender } = run();
    open(result);
    rerender(inputs);
    expect(result.current.mapView).toBeNull();
    expect(result.current.mapOpen).toBe(false);
  });

  it('commits once, during the render that withdrew the pane', () => {
    const { result, rerender, commits } = run();
    open(result);
    const before = commits.length;
    rerender({ hasMapPane: false, operationsShown: false });
    expect(commits.length - before).toBe(1);
    expect(commits.at(-1).mapView).toBeNull();
  });

  it('never commits a view that is held but not open', () => {
    const { result, rerender, commits } = run();
    open(result);
    rerender({ hasMapPane: false, operationsShown: false });
    expect(commits.filter((c) => c.mapView != null && !c.mapOpen)).toEqual([]);
  });

  it('keeps the view across a re-render that changes nothing', () => {
    const { result, rerender } = run();
    open(result);
    rerender({ ...OPEN });
    expect(result.current.mapView).toBe(VIEW);
  });

  it('keeps the pane mounted after the release', () => {
    const { result, rerender } = run();
    open(result);
    rerender({ hasMapPane: false, operationsShown: false });
    expect(result.current.mapMounted).toBe(true);
  });
});

describe('the route and the note', () => {
  it('holds the route it was given', () => {
    const { result } = run();
    const route = { date: '2026-10-05', eventType: 'SUNSET', locationId: 5 };
    act(() => { result.current.setMapRoute(route); });
    expect(result.current.mapRoute).toBe(route);
  });

  it('computes the next route from the last one', () => {
    const { result } = run();
    act(() => { result.current.setMapRoute({ date: '2026-10-05', eventType: 'SUNSET', locationId: 5 }); });
    act(() => { result.current.setMapRoute((prev) => ({ ...prev, locationId: 6 })); });
    expect(result.current.mapRoute).toEqual({ date: '2026-10-05', eventType: 'SUNSET', locationId: 6 });
  });

  it('holds the note it was given', () => {
    const { result } = run();
    act(() => { result.current.setMapNote('That sunrise has passed'); });
    expect(result.current.mapNote).toBe('That sunrise has passed');
  });

  it('clears the note', () => {
    const { result } = run();
    act(() => { result.current.setMapNote('That sunrise has passed'); });
    act(() => { result.current.setMapNote(null); });
    expect(result.current.mapNote).toBeNull();
  });

  it('keeps the route when the view closes', () => {
    const { result } = run();
    const route = { date: '2026-10-05', eventType: 'SUNSET', locationId: 5 };
    act(() => { result.current.setMapRoute(route); });
    open(result);
    close(result);
    expect(result.current.mapRoute).toBe(route);
  });
});

describe('identity across renders', () => {
  const STABLE = [
    'setMapView', 'setMapRoute', 'setMapNote', 'mapOpenRef', 'mapFromRef', 'mapFocusReturnRef', 'mapTitleRef',
    'screenHeadingNode', 'screenFocusNode',
  ];
  const expectSame = (before, after) => STABLE.forEach((name) => expect(after[name], name).toBe(before[name]));

  it('keeps every setter, ref and focus target when the view opens', () => {
    const { result } = run();
    const before = result.current;
    open(result);
    expectSame(before, result.current);
  });

  it('keeps every setter, ref and focus target across a re-render with new inputs', () => {
    const { result, rerender } = run();
    open(result);
    const before = result.current;
    rerender({ hasMapPane: true, operationsShown: true });
    expectSame(before, result.current);
  });
});

describe('the open ref', () => {
  it('is true once the view has opened', () => {
    const { result } = run();
    open(result);
    expect(result.current.mapOpenRef.current).toBe(true);
  });

  it('is false once the view has closed', () => {
    const { result } = run();
    open(result);
    close(result);
    expect(result.current.mapOpenRef.current).toBe(false);
  });

  it('is false once the pane is withdrawn, on a commit where no state changed', () => {
    const { result, rerender } = run();
    open(result);
    rerender({ hasMapPane: false, operationsShown: false });
    expect(result.current.mapOpenRef.current).toBe(false);
  });

  it('holds the new value for a layout effect that runs after the hook, in the commit that opened the view', () => {
    const { result, commits } = run();
    open(result);
    expect(commits.at(-1)).toEqual({ mapView: VIEW, mapOpen: true, refSeen: true });
  });

  it('holds the new value for a layout effect that runs after the hook, in the commit that closed the view', () => {
    const { result, commits } = run();
    open(result);
    close(result);
    expect(commits.at(-1)).toEqual({ mapView: null, mapOpen: false, refSeen: false });
  });
});

describe('the screen heading', () => {
  it('is the element carrying the This week heading id', () => {
    const heading = addHeading();
    const { result } = run();
    expect(result.current.screenHeadingNode()).toBe(heading);
  });

  it('is null when the heading is not on the page', () => {
    const { result } = run();
    expect(result.current.screenHeadingNode()).toBeNull();
  });

  it('is read from the page when it is called, not when the hook rendered', () => {
    const { result } = run();
    const late = addHeading();
    expect(result.current.screenHeadingNode()).toBe(late);
  });
});

describe('the screen focus target', () => {
  /** An open view with its title on the page. */
  function openWithTitle(attributes = {}, parent = document.body) {
    const hook = run();
    const title = put('h2', { tabindex: '-1', ...attributes }, parent);
    hook.result.current.mapTitleRef.current = title;
    open(hook.result);
    return { ...hook, title };
  }

  it('is the view\'s title while the view is open', () => {
    addHeading();
    const { result, title } = openWithTitle();
    expect(result.current.screenFocusNode()).toBe(title);
  });

  it('is This week\'s heading while the view is closed, even with a title in hand', () => {
    const heading = addHeading();
    const { result } = openWithTitle();
    close(result);
    expect(result.current.screenFocusNode()).toBe(heading);
  });

  it('is This week\'s heading when the open view has no title yet', () => {
    const heading = addHeading();
    const { result } = run();
    open(result);
    expect(result.current.screenFocusNode()).toBe(heading);
  });

  it('is This week\'s heading when the title has left the page', () => {
    const heading = addHeading();
    const { result, title } = openWithTitle();
    title.remove();
    expect(result.current.screenFocusNode()).toBe(heading);
  });

  it('is This week\'s heading when the title sits inside a hidden ancestor', () => {
    const heading = addHeading();
    const shell = put('div', { hidden: '' });
    const { result } = openWithTitle({}, shell);
    expect(result.current.screenFocusNode()).toBe(heading);
  });

  it('is null when the view is closed and the heading is not on the page', () => {
    const { result } = run();
    expect(result.current.screenFocusNode()).toBeNull();
  });
});

describe('focus when the view closes', () => {
  it('has the opener focused by the time a layout effect after the hook runs, in the closing commit', () => {
    const heading = addHeading();
    const opener = addOpener();
    const focused = [];
    const { result } = renderHook((props) => {
      const state = useMapViewState(props);
      useLayoutEffect(() => { focused.push(document.activeElement); });
      return state;
    }, { initialProps: OPEN });
    result.current.mapFromRef.current = opener;
    open(result);
    close(result);
    expect(focused.at(-1)).toBe(opener);
    expect(heading).not.toHaveFocus();
  });

  /** An open view whose opener is a button on the page, plus the heading the fallback would reach. */
  function openFrom(parent = document.body) {
    const heading = addHeading();
    const opener = addOpener(parent);
    const hook = run();
    hook.result.current.mapFromRef.current = opener;
    open(hook.result);
    return { ...hook, heading, opener };
  }

  it('returns focus to the opener when it is still on screen', () => {
    const { result, opener } = openFrom();
    close(result);
    expect(opener).toHaveFocus();
  });

  it('focuses the opener without scrolling', () => {
    const { result, opener } = openFrom();
    const focus = vi.spyOn(opener, 'focus');
    close(result);
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it('falls back to This week\'s heading when the opener has left the page', () => {
    const { result, opener, heading } = openFrom();
    opener.remove();
    close(result);
    expect(heading).toHaveFocus();
  });

  it('falls back to This week\'s heading when the opener sits in an inert region', () => {
    const inert = put('div', { inert: '' });
    const { result, heading } = openFrom(inert);
    close(result);
    expect(heading).toHaveFocus();
  });

  it('falls back to This week\'s heading when the opener sits in a hidden region', () => {
    const hidden = put('div', { hidden: '' });
    const { result, heading } = openFrom(hidden);
    close(result);
    expect(heading).toHaveFocus();
  });

  it('falls back to This week\'s heading when the view had no opener', () => {
    const heading = addHeading();
    const { result } = run();
    open(result);
    close(result);
    expect(heading).toHaveFocus();
  });

  it('focuses the heading without scrolling', () => {
    const { result, opener, heading } = openFrom();
    opener.remove();
    const focus = vi.spyOn(heading, 'focus');
    close(result);
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it('moves no focus when the closer places it itself (skip mode)', () => {
    const { result, opener, heading } = openFrom();
    const elsewhere = focusElsewhere();
    result.current.mapFocusReturnRef.current = 'skip';
    close(result);
    expectFocusOnly(elsewhere, opener, heading);
  });

  it('is back in restore mode after a skipped close', () => {
    const { result } = openFrom();
    result.current.mapFocusReturnRef.current = 'skip';
    close(result);
    expect(result.current.mapFocusReturnRef.current).toBe('restore');
  });

  it('is back in restore mode after a restored close', () => {
    const { result } = openFrom();
    close(result);
    expect(result.current.mapFocusReturnRef.current).toBe('restore');
  });

  it('forgets the opener after a restored close', () => {
    const { result } = openFrom();
    close(result);
    expect(result.current.mapFromRef.current).toBeNull();
  });

  it('forgets the opener after a skipped close', () => {
    const { result } = openFrom();
    result.current.mapFocusReturnRef.current = 'skip';
    close(result);
    expect(result.current.mapFromRef.current).toBeNull();
  });

  it('restores focus after a skipped close once the next view closes', () => {
    const { result, opener } = openFrom();
    result.current.mapFocusReturnRef.current = 'skip';
    close(result);
    result.current.mapFromRef.current = opener;
    open(result);
    close(result);
    expect(opener).toHaveFocus();
  });

  it('runs the focus return after the open ref has been updated', () => {
    const { result, opener } = openFrom();
    const seen = [];
    opener.addEventListener('focus', () => seen.push(result.current.mapOpenRef.current));
    close(result);
    expect(seen).toEqual([false]);
  });

  it('moves no focus while the view stays open', () => {
    const { result, rerender, opener, heading } = openFrom();
    rerender({ ...OPEN });
    expect(opener).not.toHaveFocus();
    expect(heading).not.toHaveFocus();
    expect(result.current.mapOpen).toBe(true);
  });

  it('moves no focus when the view has never opened', () => {
    const heading = addHeading();
    const { rerender } = run();
    rerender({ ...OPEN });
    expect(heading).not.toHaveFocus();
  });

  it('moves focus once, not again on a later commit', () => {
    const { result, rerender, opener, heading } = openFrom();
    close(result);
    const elsewhere = focusElsewhere();
    rerender({ ...OPEN });
    expectFocusOnly(elsewhere, opener, heading);
  });

  it('returns focus when the pane is withdrawn under an open view', () => {
    const { rerender, opener } = openFrom();
    rerender({ hasMapPane: false, operationsShown: false });
    expect(opener).toHaveFocus();
  });

  it('returns focus when Operations opens over an open view', () => {
    const { rerender, opener } = openFrom();
    rerender({ hasMapPane: true, operationsShown: true });
    expect(opener).toHaveFocus();
  });

  it('finds the heading on the page when the hook has to fall back, by its role and name', () => {
    const heading = addHeading();
    heading.textContent = 'This week';
    const { result } = run();
    open(result);
    close(result);
    expect(screen.getByRole('heading', { name: 'This week' })).toHaveFocus();
  });
});

describe('focus return to a control that is inert for the closing commit', () => {
  /** A frame callback held back, so a test says when the next frame runs. */
  function holdFrames() {
    const frames = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { frames.push(cb); return frames.length; });
    return () => act(() => { frames.splice(0).forEach((cb) => cb(0)); });
  }

  /** The view open from a button inside a covered wrapper, then closed. */
  function closeFromCovered() {
    const heading = addHeading();
    const wrapper = put('div', { inert: '' });
    const opener = addOpener(wrapper);
    const runFrames = holdFrames();
    const { result } = run();
    result.current.mapFromRef.current = opener;
    open(result);
    close(result);
    return {
      heading, wrapper, opener, runFrames,
    };
  }

  it('gives the control focus a frame later, once it is no longer inert', () => {
    const { heading, wrapper, opener, runFrames } = closeFromCovered();
    expect(heading).toHaveFocus();

    wrapper.removeAttribute('inert');
    runFrames();

    expect(opener).toHaveFocus();
  });

  it('leaves focus on the heading while the control stays inert', () => {
    const { heading, runFrames } = closeFromCovered();
    runFrames();
    expect(heading).toHaveFocus();
  });

  it('does not take focus back from where the reader has moved it', () => {
    const { wrapper, runFrames } = closeFromCovered();
    const elsewhere = focusElsewhere();

    wrapper.removeAttribute('inert');
    runFrames();

    expect(elsewhere).toHaveFocus();
  });
});
