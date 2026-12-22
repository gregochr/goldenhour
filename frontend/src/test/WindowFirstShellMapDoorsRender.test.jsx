import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, render, screen,
} from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { shellCtx } from './askShellHarness.jsx';

/**
 * The map view's doors, as the shell hands them on and registers them (split plan W7b): which functions keep their
 * identity across a render, and what the registration with `App` does when the shell renders again. The Coming up pane
 * is a stub that records the `onShowOnMap` it was handed on every render, which no other suite captures
 * (the registration and chunk-warm pins live in `WindowFirstShellMapView.test.jsx`).
 */
const seen = vi.hoisted(() => ({ showOnMap: [] }));
vi.mock('../components/FurtherAhead.jsx', () => ({
  default: ({ onShowOnMap }) => {
    seen.showOnMap.push(onShowOnMap);
    return <div data-testid="stub-further-ahead" />;
  },
}));

/** Renders the shell; `rerenderShell` hands it new props, which renders it again. */
function mount(props = {}) {
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(shellCtx());
  const base = {
    onOpenSettings: vi.fn(),
    onSignOut: vi.fn(),
    locations: [],
    onOpenMapTab: vi.fn(),
    mapPane: <div data-testid="map-pane-stub" className="wf-map-tab" />,
    registerOpenMap: vi.fn(),
    ...props,
  };
  const ui = (next = {}) => <WindowFirstShell {...base} {...next} />;
  const view = render(ui());
  return { ...view, props: base, rerenderShell: (next) => view.rerender(ui(next)) };
}

/** Mounts the shell, waits for Coming up, and returns the `showOnMap` it was first handed. */
async function mountSeeingComingUp() {
  const shell = mount();
  await screen.findByTestId('stub-further-ahead');
  return { shell, first: seen.showOnMap.at(-1) };
}

/** Hands the mounted shell these props, as one render. */
const rerenderWith = (shell, next) => act(async () => { shell.rerenderShell(next); });

beforeEach(() => {
  seen.showOnMap = [];
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the doors the shell hands on (split plan W7b)', () => {
  it('hands Coming up one showOnMap, render after render', async () => {
    const { shell, first } = await mountSeeingComingUp();
    await rerenderWith(shell, { onFindOnMap: vi.fn() });
    expect(seen.showOnMap.at(-1)).toBe(first);
  });

  it('hands Coming up the same showOnMap again after the Map door returns', async () => {
    const { shell, first } = await mountSeeingComingUp();
    await rerenderWith(shell, { onOpenMapTab: null });
    await rerenderWith(shell, { onOpenMapTab: vi.fn() });
    expect(seen.showOnMap.at(-1)).toBe(first);
  });

  it('hands Coming up no door of the shell\'s own while App offers none', async () => {
    const { shell, first } = await mountSeeingComingUp();
    await rerenderWith(shell, { onOpenMapTab: null });
    expect(seen.showOnMap.at(-1)).not.toBe(first);
  });

  it('hands Coming up the same fallback door, render after render, while App offers none', async () => {
    const shell = mount({ onOpenMapTab: null });
    await screen.findByTestId('stub-further-ahead');
    const fallback = seen.showOnMap.at(-1);
    await rerenderWith(shell, { onFindOnMap: vi.fn() });
    expect(seen.showOnMap.at(-1)).toBe(fallback);
  });

  it('hands Coming up a fallback door that opens nothing', async () => {
    mount({ onOpenMapTab: null });
    await screen.findByTestId('stub-further-ahead');
    await act(async () => { seen.showOnMap.at(-1)({ kind: 'astro', date: '2026-10-05' }); });
    expect(screen.queryByTestId('map-screen')).toBeNull();
  });
});
