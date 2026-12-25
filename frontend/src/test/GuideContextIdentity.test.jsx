import React, { useEffect } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { GuideProvider, useGuide } from '../context/GuideContext.jsx';
import { installViewport, resetViewport } from './askViewport.js';

const seen = { current: null, values: [] };
function Reader() {
  const guide = useGuide();
  useEffect(() => { seen.current = guide; seen.values.push(guide); });
  return null;
}

const tree = (screenName) => <GuideProvider activeScreen={screenName}><Reader /></GuideProvider>;
const mount = (width = 1280) => {
  const viewport = installViewport(width);
  seen.values = [];
  return { viewport, ...render(tree('plan')) };
};
const open = (...args) => act(() => seen.current.openGuide(...args));

describe('GuideProvider across renders', () => {
  afterEach(() => { cleanup(); resetViewport(); });

  it('the value is the same object until the guide changes, and the doors never change', () => {
    const view = mount();
    const shut = seen.current;
    view.rerender(tree('plan'));
    expect(seen.current).toBe(shut);
    open('map');
    const up = seen.current;
    view.rerender(tree('plan'));
    expect(seen.current).toBe(up);
    act(() => seen.current.trackGuide({ page: 'planning', title: 'x', hash: '' }));
    act(() => seen.current.closeGuide());
    seen.values.forEach((value) => {
      expect(value.openGuide).toBe(shut.openGuide);
      expect(value.closeGuide).toBe(shut.closeGuide);
      expect(value.trackGuide).toBe(shut.trackGuide);
    });
  });

  it('a note belongs to the open that passed it, and a second close counts nothing', () => {
    mount();
    open('map', '#filters', { note: 'two hours old' });
    expect(seen.current).toMatchObject({ note: 'two hours old', hash: 'filters', nonce: 1, focusKey: 1 });
    open('map');
    expect(seen.current).toMatchObject({ note: null, hash: '', nonce: 2 });
    act(() => seen.current.closeGuide({ restoreFocus: false }));
    act(() => seen.current.closeGuide());
    expect(seen.current.lastClose).toEqual({ seq: 1, restoreFocus: false, doorInDock: false });
  });

  it('a second open of a sheet takes its own note, or none', () => {
    mount(390);
    open('map', '', { note: 'first' });
    open('planning', '', { note: 'second' });
    expect(seen.current).toMatchObject({ page: 'planning', note: 'second', presentation: 'sheet' });
    open('map');
    expect(seen.current.note).toBeNull();
  });

  it('a docked guide that follows the screen forgets the reported page and keeps focus key and note', () => {
    const view = mount();
    open('planning', '#tides', { note: 'n' });
    act(() => seen.current.trackGuide({ page: 'planning', title: 'x', hash: '' }));
    view.rerender(tree('map'));
    expect(seen.current).toMatchObject({
      page: 'map', hash: '', nonce: 2, focusKey: 1, note: 'n', tracked: null,
    });
  });

  it('a resize that stays on one side of 1024px leaves the guide as it was', () => {
    const { viewport } = mount(768);
    open('map');
    const up = seen.current;
    act(() => viewport.resize(390));
    expect(seen.current).toBe(up);
  });
});
