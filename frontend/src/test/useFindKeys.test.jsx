import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, renderHook,
} from '@testing-library/react';
import useFindKeys from '../hooks/useFindKeys.js';

/** The hook over a stand-in shell root that holds both Find buttons. */
function draw(over = {}) {
  const root = document.createElement('div');
  root.innerHTML = '<button data-testid="window-first-search"></button><button data-testid="map-screen-find"></button>';
  document.body.append(root);
  const spies = {
    setSearchSeed: vi.fn(), setLensPopover: vi.fn(), onFindOpenChange: vi.fn(),
  };
  const input = {
    searchSeed: null, findOffered: true, stackedOverLayer: false, guideModal: false, shellRef: { current: root },
    mapOpen: false, sheetSpot: null, sheetKey: null, areaSheet: null, ...spies, ...over,
  };
  const view = renderHook((props) => useFindKeys(props), { initialProps: input });
  const button = (testId) => root.querySelector(`[data-testid="${testId}"]`);
  return {
    ...spies, ...view, button, redraw: (next) => view.rerender({ ...input, ...next }),
  };
}

function chord(init = {}, target = document) {
  const press = new KeyboardEvent('keydown', {
    key: 'k', metaKey: true, bubbles: true, cancelable: true, ...init,
  });
  fireEvent(target, press);
  return press;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('useFindKeys — the button', () => {
  it('closes the lens popover and opens Find empty', () => {
    const hook = draw();
    act(() => { hook.result.current(); });
    expect(hook.setLensPopover).toHaveBeenCalledWith(null);
    expect(hook.setSearchSeed).toHaveBeenCalledWith('');
  });

  it.each([
    ['not offered', { findOffered: false }],
    ['under a sheet layer', { stackedOverLayer: true }],
    ['under the guide', { guideModal: true }],
  ])('refuses when %s', (_what, over) => {
    const hook = draw(over);
    act(() => { hook.result.current(); });
    expect(hook.setLensPopover).not.toHaveBeenCalled();
    expect(hook.setSearchSeed).not.toHaveBeenCalled();
  });
});

describe('useFindKeys — ⌘K', () => {
  it('opens Find and takes the key', () => {
    const hook = draw();
    expect(chord().defaultPrevented).toBe(true);
    expect(hook.setSearchSeed).toHaveBeenCalledWith('');
  });

  it('closes an open Find, even from a field and under a sheet layer', () => {
    const hook = draw({ searchSeed: '', stackedOverLayer: true });
    const field = document.body.appendChild(document.createElement('input'));
    expect(chord({}, field).defaultPrevented).toBe(true);
    expect(hook.setSearchSeed).toHaveBeenCalledWith(null);
  });

  it.each([
    ['another key', {}, { key: 'j' }],
    ['a held key', {}, { repeat: true }],
    ['the guide over an open Find', { searchSeed: '', guideModal: true }, {}],
    ['not offered', { findOffered: false }, {}],
    ['a sheet layer', { stackedOverLayer: true }, {}],
    ['the guide', { guideModal: true }, {}],
  ])('leaves the key to the browser: %s', (_what, over, init) => {
    const hook = draw(over);
    expect(chord(init).defaultPrevented).toBe(false);
    expect(hook.setSearchSeed).not.toHaveBeenCalled();
  });

  it('leaves it over a dialog that is not the shell\'s', () => {
    const hook = draw();
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    expect(chord().defaultPrevented).toBe(false);
    expect(hook.setSearchSeed).not.toHaveBeenCalled();
  });

  it('leaves it to a field the reader is typing in', () => {
    const hook = draw();
    const field = document.body.appendChild(document.createElement('input'));
    expect(chord({}, field).defaultPrevented).toBe(false);
    expect(hook.setSearchSeed).not.toHaveBeenCalled();
  });

  it.each([
    ['the seed', { searchSeed: '' }, null],
    ['the offer', { findOffered: false }, undefined],
    ['a sheet layer', { stackedOverLayer: true }, undefined],
    ['the guide', { guideModal: true }, undefined],
  ])('reads %s as it is now, not as first drawn', (_what, next, expected) => {
    const hook = draw();
    hook.redraw(next);
    chord();
    expect(hook.setSearchSeed.mock.calls).toEqual(expected === undefined ? [] : [[expected]]);
  });

  it('stops listening when it unmounts', () => {
    const hook = draw();
    hook.unmount();
    chord();
    expect(hook.setSearchSeed).not.toHaveBeenCalled();
  });
});

describe('useFindKeys — the map pane and focus', () => {
  it('tells the map pane as Find opens and closes, and only then', () => {
    const hook = draw();
    hook.redraw({ searchSeed: '' });
    hook.redraw({ searchSeed: '', mapOpen: true });
    hook.redraw({ searchSeed: null });
    expect(hook.onFindOpenChange.mock.calls).toEqual([[false], [true], [false]]);
  });

  it.each([
    ['the screen', false, 'window-first-search'],
    ['the map view', true, 'map-screen-find'],
  ])('returns focus to %s\'s Find button after a close that left it nowhere', (_what, mapOpen, testId) => {
    const hook = draw({ mapOpen, searchSeed: '' });
    const focus = vi.spyOn(hook.button(testId), 'focus');
    hook.redraw({ searchSeed: null });
    expect(document.activeElement).toBe(hook.button(testId));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it.each([
    ['it was never open', {}, { searchSeed: null }],
    ['it is still open', { searchSeed: '' }, { searchSeed: 'north' }],
  ])('leaves focus alone when %s', (_what, first, next) => {
    const hook = draw(first);
    hook.redraw(next);
    expect(document.activeElement).toBe(document.body);
  });

  it.each([
    ['a place sheet', { sheetSpot: { id: 1 } }],
    ['the spot list', { sheetKey: 'k' }],
    ['an area sheet', { areaSheet: { id: 2 } }],
  ])('leaves focus alone when a pick left %s standing', (_what, standing) => {
    const hook = draw({ searchSeed: '' });
    hook.redraw({ searchSeed: null, ...standing });
    expect(document.activeElement).toBe(document.body);
  });

  it('manages with no Find button to go back to, as when Operations has taken the screen', () => {
    const hook = draw({ searchSeed: '' });
    hook.button('window-first-search').remove();
    expect(() => hook.redraw({ searchSeed: null, findOffered: false })).not.toThrow();
  });

  it('leaves focus with whoever holds it', () => {
    const hook = draw({ searchSeed: '' });
    const other = document.body.appendChild(document.createElement('button'));
    other.focus();
    hook.redraw({ searchSeed: null });
    expect(document.activeElement).toBe(other);
  });
});
