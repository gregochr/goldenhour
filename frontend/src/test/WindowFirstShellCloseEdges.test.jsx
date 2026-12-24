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
  act, cleanup, fireEvent, screen, waitFor,
} from '@testing-library/react';
import { resetViewport } from './askViewport.js';
import { matrixCtx, OPERATIONS_PANE, renderAskShell } from './askShellHarness.jsx';
import { openMapView } from './shellMapDoor.js';
import { NOW, readyResponse } from './askFixtures.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { useMapList } from '../context/MapListContext.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';

const seen = vi.hoisted(() => ({ find: null }));
const AREA = vi.hoisted(() => ({ id: 8, name: 'North', locationIds: [42] }));

vi.mock('../api/almanacApi.js', () => ({
  getAlmanac: vi.fn(() => Promise.resolve({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  })),
  ALMANAC_DAYS: 90,
}));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));
vi.mock('../components/WindowSpotSheet.jsx', () => ({ default: () => <div role="dialog" data-testid="list-stub" /> }));
vi.mock('../components/PlanSearch.jsx', () => ({
  default: (props) => { seen.find = props; return <div role="dialog" data-testid="find-stub" />; },
}));
vi.mock('../components/AreaSheet.jsx', () => ({ default: () => <div role="dialog" data-testid="area-stub" /> }));
vi.mock('../hooks/useAreaFind.js', async (importOriginal) => ({
  ...await importOriginal(), default: () => ({ directory: [AREA], outlook: new Map() }),
}));
import { getReady } from '../api/askApi.js';

function Probe() {
  const door = useMapList();
  const card = briefingContext.useWindowFirstBriefing().windowCards[0];
  const request = {
    key: card.key, spotKeys: new Set(['#1']), floorId: 'any', tierId: '45', warnIds: new Set(), onPick: vi.fn(),
  };
  return <button type="button" data-testid="probe-open" onClick={() => door.openList(request)}>open</button>;
}

let b;

const press = (node) => act(async () => { fireEvent.click(node); });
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

const openFind = () => press(screen.getByTestId('window-first-search'));
const openArea = async () => {
  await openFind();
  await act(async () => { seen.find.onPickArea(AREA); seen.find.onClose(); });
};
const openList = async () => {
  openMapView();
  await press(screen.getByTestId('probe-open'));
};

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
