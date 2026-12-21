import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, render, screen,
} from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import * as shellChunks from '../components/shell/shellChunks.js';
import { shellCtx } from './askShellHarness.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';

/**
 * The map view's doors, as the shell hands them on and registers them (split plan W7b): which functions keep their
 * identity across a render, and what the registration with `App` does when the shell renders again. The Coming up pane
 * is a stub that records the `onShowOnMap` it was handed on every render, which no other suite captures.
 */
const seen = vi.hoisted(() => ({ showOnMap: [] }));
vi.mock('../components/FurtherAhead.jsx', () => ({
  default: ({ onShowOnMap }) => {
    seen.showOnMap.push(onShowOnMap);
    return <div data-testid="stub-further-ahead" />;
  },
}));

let browser;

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
  browser = installBackBrowser();
  vi.spyOn(shellChunks, 'warmStackedChunks').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  uninstallBackBrowser();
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
});

describe('the registration with App, as the shell renders (split plan W7b)', () => {
  it('registers the doors once, however often the shell renders', async () => {
    const shell = mount();
    await rerenderWith(shell, { onFindOnMap: vi.fn() });
    await rerenderWith(shell, { onOpenMapTab: vi.fn() });
    expect(shell.props.registerOpenMap).toHaveBeenCalledTimes(1);
  });

  it('withdraws the doors from the old registrar when App hands over a new one', async () => {
    const shell = mount();
    await rerenderWith(shell, { registerOpenMap: vi.fn() });
    expect(shell.props.registerOpenMap).toHaveBeenLastCalledWith(null);
  });

  it('registers the doors with a new registrar', async () => {
    const shell = mount();
    const next = vi.fn();
    await rerenderWith(shell, { registerOpenMap: next });
    expect(next).toHaveBeenCalledExactlyOnceWith({ open: expect.any(Function), close: expect.any(Function) });
  });
});

describe('opening the view warms the chunks it stacks (split plan W7b)', () => {
  /** Mounts the shell, clears the warm spy, and opens the view through the door registered with App. */
  async function openRegistered(props) {
    const shell = mount(props);
    shellChunks.warmStackedChunks.mockClear();
    await act(async () => { shell.props.registerOpenMap.mock.calls[0][0].open({}); });
    await browser.settle();
  }

  it('warms them when the view opens', async () => {
    await openRegistered();
    expect(shellChunks.warmStackedChunks).toHaveBeenCalledTimes(1);
  });

  it('warms nothing when there is no map pane to open', async () => {
    await openRegistered({ mapPane: null });
    expect(shellChunks.warmStackedChunks).not.toHaveBeenCalled();
  });
});
