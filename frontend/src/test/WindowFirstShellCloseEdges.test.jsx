/**
 * What closes the shell's layers from outside: Back (the first four layers), the settings and Operations edges, and the
 * focus Operations hands back. Pinned before they move into hooks (shell-app-split-plan.md F4). The registered closer is
 * `WindowFirstShellCloseList.test.jsx`'s.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, screen, waitFor,
} from '@testing-library/react';
import { resetViewport } from './askViewport.js';
import { matrixCtx, OPERATIONS_PANE, renderAskShell } from './askShellHarness.jsx';
import { NOW, readyResponse } from './askFixtures.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import {
  openArea, openFind, openList, Probe, seen,
} from './shellLayerHarness.jsx';

vi.mock('../api/almanacApi.js', async () => (await import('./shellLayerHarness.jsx')).almanacMock());
vi.mock('../api/askApi.js', async (importOriginal) => (await import('./shellLayerHarness.jsx')).askApiMock(importOriginal));
vi.mock('../components/WindowSpotSheet.jsx', async () => (await import('./shellLayerHarness.jsx')).spotSheetMock());
vi.mock('../components/PlanSearch.jsx', async () => (await import('./shellLayerHarness.jsx')).planSearchMock());
vi.mock('../components/AreaSheet.jsx', async () => (await import('./shellLayerHarness.jsx')).areaSheetMock());
vi.mock('../hooks/useAreaFind.js', async (importOriginal) => (
  (await import('./shellLayerHarness.jsx')).areaFindMock(importOriginal)));
import { getReady } from '../api/askApi.js';

let b;

const settle = () => act(async () => {
  for (let i = 0; i < 2; i += 1) {
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    b.flush();
  }
});
const back = async () => {
  b.userBack();
  await settle();
};

const draw = (props = {}) => renderAskShell({
  width: 1280, ctx: matrixCtx(), props: { mapPane: <Probe />, operationsPane: OPERATIONS_PANE, ...props },
});

const find = () => screen.queryByTestId('find-stub');
const area = () => screen.queryByTestId('area-stub');
const list = () => screen.queryByTestId('list-stub');
const mapShown = () => !screen.getByTestId('map-screen').hasAttribute('hidden');

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  localStorage.clear();
  getReady.mockResolvedValue(readyResponse());
  b = installBackBrowser();
});

afterEach(() => {
  cleanup();
  uninstallBackBrowser();
  vi.restoreAllMocks();
  vi.useRealTimers();
  resetViewport();
  seen.find = null;
});

describe('WindowFirstShell — Back closes a layer', () => {
  it.each([
    ['Find', openFind, find],
    ['the area sheet', openArea, area],
  ])('closes %s', async (_name, open, layer) => {
    draw();
    await open();
    await waitFor(() => expect(layer()).not.toBeNull());
    await settle();

    await back();

    await waitFor(() => expect(layer()).toBeNull());
  });

  it('takes the spot list first and the map view under it second', async () => {
    draw();
    await openList();
    await waitFor(() => expect(list()).not.toBeNull());
    await settle();

    await back();
    await waitFor(() => expect(list()).toBeNull());
    expect(mapShown()).toBe(true);

    await back();
    await waitFor(() => expect(mapShown()).toBe(false));
  });
});

describe('WindowFirstShell — the edges that close every layer', () => {
  it.each([
    ['settings', { settingsOpen: true }],
    ['Operations', { operationsOpen: true }],
  ])('closes Find when %s opens', async (_name, next) => {
    const view = draw();
    await openFind();
    await waitFor(() => expect(find()).not.toBeNull());

    await act(async () => { view.rerenderShell(next); });

    expect(find()).toBeNull();
  });

  it('is keyed on the edge: a Find opened while settings stands stays up, through its close too', async () => {
    const view = draw();
    await act(async () => { view.rerenderShell({ settingsOpen: true }); });
    await openFind();
    await act(async () => { view.rerenderShell({ settingsOpen: true }); });
    expect(find()).not.toBeNull();

    await act(async () => { view.rerenderShell({ settingsOpen: false }); });

    expect(find()).not.toBeNull();
  });
});

describe('WindowFirstShell — Operations closing', () => {
  it('returns focus to the ☰ button, and only on closing', async () => {
    const view = draw();
    const button = screen.getByTestId('masthead-menu-button');
    expect(button).not.toHaveFocus();

    await act(async () => { view.rerenderShell({ operationsOpen: true }); });
    expect(button).not.toHaveFocus();
    await act(async () => { view.rerenderShell({ operationsOpen: false }); });

    expect(screen.getByTestId('masthead-menu-button')).toHaveFocus();
  });
});
