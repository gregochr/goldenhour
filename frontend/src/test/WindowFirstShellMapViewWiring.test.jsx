import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { renderAskShell } from './askShellHarness.jsx';
import { resetViewport } from './askViewport.js';
import { openMapView } from './shellMapDoor.js';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { getAskSettings, getReady } from '../api/askApi.js';
import { readyResponse, settings } from './askFixtures.js';

/**
 * What the shell hands the map view that only the shell can get wrong: where it ends beside the dock, the Ask choice a
 * later press overtook and the way the map says so, and which dialogs hold a press on the scrim.
 */
const guide = vi.hoisted(() => ({ modal: false }));
const dock = vi.hoisted(() => ({ edge: 340 }));
const overtake = vi.hoisted(() => vi.fn());
vi.mock('../context/GuideContext.jsx', async (original) => {
  const actual = await original();
  const Real = actual.useGuide;
  return { ...actual, useGuide: () => ({ ...Real(), guideModal: guide.modal }) };
});
vi.mock('../hooks/useDockEdge.js', () => ({ default: () => dock.edge }));
vi.mock('../hooks/useAskChoiceSuperseded.js', () => ({
  default: () => ({ overtakenNonce: 7, overtakenAnswerId: 3, overtake }),
}));
vi.mock('../api/almanacApi.js', () => ({
  ALMANAC_DAYS: 90,
  getAlmanac: vi.fn().mockResolvedValue({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  }),
}));
vi.mock('../api/askApi.js', async (original) => ({
  ...await original(), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));

/** What `MapView` reads of the view's context about Ask. */
function AskPane() {
  const mapScreen = useMapScreen();
  return (
    <button type="button" data-testid="ask-pane" onClick={() => mapScreen?.overtakeAsk()}>
      {`${mapScreen?.askOvertaken} ${mapScreen?.askOvertakenAnswer}`}
    </button>
  );
}

async function openView(width = 1280) {
  renderAskShell({ width, props: { mapPane: <AskPane />, onOpenMapTab: vi.fn() } });
  await act(async () => { openMapView(); });
}

const pressScrim = () => act(async () => {
  fireEvent.pointerDown(screen.getByTestId('map-screen-scrim'));
  fireEvent.click(screen.getByTestId('map-screen-scrim'));
});
const viewIsOpen = () => !screen.getByTestId('map-screen').hasAttribute('hidden');

beforeEach(() => {
  guide.modal = false;
  dock.edge = 340;
  overtake.mockClear();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetViewport();
});

describe('the map view the shell builds', () => {
  it('ends where the dock column begins', async () => {
    await openView();
    expect(screen.getByTestId('map-screen').style.getPropertyValue('--wf-map-right')).toBe('340px');
  });

  it('hands the pane what a later press overtook, and the way to overtake', async () => {
    await openView();
    expect(screen.getByTestId('ask-pane')).toHaveTextContent('7 3');

    fireEvent.click(screen.getByTestId('ask-pane'));

    expect(overtake).toHaveBeenCalledTimes(1);
  });

  it('stays open under a press on the scrim while the guide is up as a dialog', async () => {
    guide.modal = true;
    await openView();

    await pressScrim();

    expect(viewIsOpen()).toBe(true);
  });

  it('stays open under a press on the scrim while the Ask sheet is up', { timeout: 30000 }, async () => {
    await openView(800);
    await act(async () => { fireEvent.click(await screen.findByTestId('ask-field')); });
    expect(await screen.findByTestId('ask-input', {}, { timeout: 20000 })).toBeInTheDocument();

    await pressScrim();

    expect(viewIsOpen()).toBe(true);
  });
});

describe('the map view across a resize and a dock change', () => {
  const resize = (view, width) => act(async () => { view.viewport.resize(width); });

  it('is the same view after the phone is turned wide and back, never a fresh one', async () => {
    const view = renderAskShell({ width: 390, props: { mapPane: <AskPane />, onOpenMapTab: vi.fn() } });
    await act(async () => { openMapView(); });
    const before = screen.getByTestId('map-screen');

    await resize(view, 1280);
    expect(screen.getByTestId('map-screen')).toBe(before);
    await resize(view, 390);

    expect(screen.getByTestId('map-screen')).toBe(before);
  });

  it('is the same view after the dock edge moves', async () => {
    const view = renderAskShell({ width: 1280, props: { mapPane: <AskPane />, onOpenMapTab: vi.fn() } });
    await act(async () => { openMapView(); });
    const before = screen.getByTestId('map-screen');

    dock.edge = 280;
    await act(async () => { view.rerenderShell(); });

    expect(screen.getByTestId('map-screen').style.getPropertyValue('--wf-map-right')).toBe('280px');
    expect(screen.getByTestId('map-screen')).toBe(before);
  });
});
