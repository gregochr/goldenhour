/**
 * `closeShellLayers` seen from outside: each layer is opened the way a reader opens it, and the closer the shell
 * registers with `App` takes it down. Nine states, one case each (the spot list's key and snapshot are one case).
 * Pinned before the state moves into `useShellLayerState` (shell-app-split-plan.md F3).
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, screen,
} from '@testing-library/react';
import { resetViewport } from './askViewport.js';
import { matrixCtx, renderAskShell } from './askShellHarness.jsx';
import { openMapView } from './shellMapDoor.js';
import { NOW, readyResponse } from './askFixtures.js';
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

const LIGHT = {
  label: 'Home · NE66 1NG',
  shortLabel: 'NE66 1NG',
  civilDawn: '05:32',
  sunrise: '06:04',
  sunset: '19:58',
  civilDusk: '20:31',
};

function Probe() {
  const door = useMapList();
  const card = briefingContext.useWindowFirstBriefing().windowCards[0];
  const request = {
    key: card.key, spotKeys: new Set(['#1']), floorId: 'any', tierId: '45', warnIds: new Set(), onPick: vi.fn(),
  };
  return <button type="button" data-testid="probe-open" onClick={() => door.openList(request)}>open</button>;
}

const press = (node) => act(async () => { fireEvent.click(node); });

/** Renders the shell at `width` with a registered closer. */
function draw({ width = 1280, ctx = {}, props = {} } = {}) {
  const registerCloseDialogs = vi.fn();
  renderAskShell({
    width,
    ctx: { ...matrixCtx(), ...ctx },
    props: { registerCloseDialogs, mapPane: <Probe />, ...props },
  });
  return () => act(async () => { registerCloseDialogs.mock.calls.at(-1)[0](); });
}

const openFind = () => press(screen.getByTestId('window-first-search'));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  getReady.mockResolvedValue(readyResponse());
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  resetViewport();
  seen.find = null;
});

/** Each case: how to reach the layer, and the node that shows it is open. */
const LAYERS = [
  ['the Map\'s spot list', {}, async () => { openMapView(); await press(screen.getByTestId('probe-open')); },
    () => screen.queryByTestId('list-stub')],
  ['Find', {}, openFind, () => screen.queryByTestId('find-stub')],
  ['the area sheet', {}, async () => {
    await openFind();
    await act(async () => { seen.find.onPickArea(AREA); seen.find.onClose(); });
  }, () => screen.queryByTestId('area-stub')],
  ['the Ask sheet', { width: 390 }, async () => press(await screen.findByTestId('ask-bar')),
    () => screen.queryByRole('dialog', { name: 'Ask PhotoCast' })],
  ['the Ask upsell', { width: 390, ctx: { isPro: false, isLiteUser: true } },
    async () => press(await screen.findByTestId('ask-bar')), () => screen.queryByTestId('wf-ask-upsell')],
  ['the ☰ menu', {}, async () => press(screen.getByTestId('masthead-menu-button')),
    () => screen.queryByTestId('masthead-menu')],
  ['the phone\'s light popover', { width: 390, props: { light: LIGHT } },
    async () => press(screen.getByTestId('masthead-light-button')),
    () => screen.queryByTestId('masthead-light-popover')],
  ['the phone lens\'s Drive popover', { width: 390 },
    async () => press(screen.getByTestId('window-first-lens-tiers-trigger')),
    () => screen.queryByTestId('window-first-lens-tiers-pop')],
];

describe('WindowFirstShell — the registered closer takes down every layer', () => {
  it.each(LAYERS)('closes %s', async (_name, options, open, layer) => {
    const close = draw(options);
    await open();
    await vi.waitFor(() => expect(layer()).not.toBeNull());

    await close();

    expect(layer()).toBeNull();
  });
});
