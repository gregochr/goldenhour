import { openMapView } from './shellMapDoor.js';
import React, { useEffect, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { renderHook, act as hookAct } from '@testing-library/react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAskPlaceSlot, useAskPlaceSlotOffer } from '../context/AskPlaceSlotContext.jsx';
import { resetViewport } from './askViewport.js';
import { renderAskShell } from './askShellHarness.jsx';
import {
  NOW, ownResponse, readyResponse, settings,
} from './askFixtures.js';

/**
 * Ask's dock as the Map's place panel shares it (docs/engineering/map-place-panel-plan.md K5, section 6 #15 to #20):
 * the slot the dock publishes through the shell's context, its body that stays mounted but goes inert and hidden while a
 * panel covers it, the Escape the dock leaves to the panel, `/` and the masthead field going Back to Ask first, the pick
 * door a card press goes through, and a dock that opens over a place without stealing focus.
 *
 * <p>The panel itself is `MapPlacePanelStacked.test.jsx`'s and the map's side is `MapViewAsk.test.jsx`'s. The "map pane"
 * here is a probe that uses the context exactly as `MapView` and `MapPlacePanel` do (`node`, `cover`, `backRef`,
 * `pickRef`, `placeOpenRef`), so what is proved is the shell's and the dock's half of the contract.
 */
vi.mock('../api/almanacApi.js', () => ({
  getAlmanac: vi.fn(() => Promise.resolve({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  })),
  ALMANAC_DAYS: 90,
}));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));
import { ask, getAskSettings, getReady } from '../api/askApi.js';

const spies = { back: vi.fn(), pick: vi.fn() };
let probeOptions = {};

/** Stands where `MapView` stands: reads the offer, stacks a panel in the slot and registers the doors. */
function MapProbe() {
  const slot = useAskPlaceSlot();
  const [stacked, setStacked] = useState(false);
  useEffect(() => {
    if (!slot) return undefined;
    const {
      placeOpenRef, pickRef, backRef, cover,
    } = slot;
    if (probeOptions.placeOpen) placeOpenRef.current = true;
    if (probeOptions.pickDoor) pickRef.current = spies.pick;
    backRef.current = stacked ? () => {
      spies.back();
      flushSync(() => setStacked(false));
      cover.set(false);
    } : null;
    return () => {
      backRef.current = null;
      pickRef.current = null;
    };
  }, [slot, stacked]);
  return (
    <div data-testid="map-pane-stub">
      <span data-testid="probe-node">{slot?.node ? slot.node.getAttribute('data-testid') : 'none'}</span>
      <button
        type="button"
        data-testid="probe-stack"
        onClick={() => { setStacked(true); slot.cover.set(true); }}
      >
        stack
      </button>
      <button
        type="button"
        data-testid="probe-unstack"
        onClick={() => { setStacked(false); slot.cover.set(false); }}
      >
        unstack
      </button>
      {stacked && slot?.node && createPortal(<button type="button" data-testid="probe-panel-button">panel</button>, slot.node)}
    </div>
  );
}

const field = () => screen.getByTestId('ask-field');
const dock = () => screen.queryByTestId('ask-dock');
const body = () => screen.getByTestId('ask-dock-body');

/** Opens the map view and the dock, and returns the dock. */
async function openMapAndDock() {
  fireEvent.click(await screen.findByTestId('ask-field'));
  const opened = await screen.findByTestId('ask-dock');
  openMapView();
  return opened;
}

async function stackPanel() {
  await act(async () => { fireEvent.click(screen.getByTestId('probe-stack')); });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  vi.resetAllMocks();
  probeOptions = {};
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetViewport();
});

describe('the slot the dock publishes', () => {
  it('is the dock\'s own place slot while the dock is open, and nothing before or after', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await screen.findByTestId('ask-field');
    openMapView();
    expect(screen.getByTestId('probe-node')).toHaveTextContent('none');

    fireEvent.click(field());
    await screen.findByTestId('ask-dock');
    expect(screen.getByTestId('probe-node')).toHaveTextContent('ask-dock-place-slot');

    fireEvent.click(screen.getByTestId('ask-dock-close'));
    expect(dock()).toBeNull();
    expect(screen.getByTestId('probe-node')).toHaveTextContent('none');
  });

  it('is a layer inside the dock, after its header, so the header is never under it', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    const opened = await openMapAndDock();

    const slot = screen.getByTestId('ask-dock-place-slot');
    expect(opened).toContainElement(slot);
    expect(slot).toHaveAttribute('data-place-slot');
    expect(slot.parentElement).toContainElement(body());
    expect(opened.querySelector('header')).not.toBeNull();
    expect(slot.parentElement.contains(opened.querySelector('header'))).toBe(false);
  });

  it('is withheld while the docked guide holds the dock\'s column: null the moment dockShown is false, node or not', () => {
    const { result, rerender } = renderHook(
      ({ dockShown }) => useAskPlaceSlotOffer({ dockShown, band: 'wide' }),
      { initialProps: { dockShown: true } },
    );
    const node = document.createElement('div');
    hookAct(() => result.current.publishNode(node));
    rerender({ dockShown: false });
    expect(result.current.node).toBeNull();
    expect(result.current.dockShown).toBe(false);
    expect(result.current.band).toBe('wide');
  });
});

describe('Ask stays mounted under a covering panel', () => {
  it('hides its body from the page and from assistive technology, and keeps the typed text and the node', async () => {
    ask.mockResolvedValue(ownResponse());
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();
    const input = screen.getByTestId('ask-input');
    await userEvent.type(input, 'a half-typed ques');

    await stackPanel();

    expect(body()).toHaveAttribute('inert');
    expect(body()).toHaveAttribute('aria-hidden', 'true');
    // Mounted, not rebuilt: the same field with the same text in it.
    expect(screen.getByTestId('ask-input')).toBe(input);
    expect(input).toHaveValue('a half-typed ques');
    // The panel is not inside the hidden part.
    expect(body()).not.toContainElement(screen.getByTestId('probe-panel-button'));
  });

  it('shows it again, with the same text, when the panel goes', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();
    const input = screen.getByTestId('ask-input');
    await userEvent.type(input, 'still here');
    await stackPanel();
    expect(body()).toHaveAttribute('inert');

    await act(async () => { fireEvent.click(screen.getByTestId('probe-unstack')); });

    expect(body()).not.toHaveAttribute('inert');
    expect(body()).not.toHaveAttribute('aria-hidden');
    expect(screen.getByTestId('ask-input')).toBe(input);
    expect(input).toHaveValue('still here');
  });

  it('leaves Ask\'s own header and ✕ live: the ✕ closes Ask and the slot goes with it', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    const opened = await openMapAndDock();
    await stackPanel();

    const close = screen.getByTestId('ask-dock-close');
    expect(close.closest('[inert]')).toBeNull();
    expect(close.closest('[aria-hidden="true"]')).toBeNull();
    fireEvent.click(close);

    expect(dock()).toBeNull();
    expect(opened.isConnected).toBe(false);
    expect(screen.getByTestId('probe-node')).toHaveTextContent('none');
  });
});

describe('Escape', () => {
  it('inside the slot is not the dock\'s: Ask stays open (the panel answers its own Escape)', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();
    await stackPanel();

    fireEvent.keyDown(screen.getByTestId('probe-panel-button'), { key: 'Escape' });

    expect(dock()).not.toBeNull();
  });

  it('anywhere else inside the dock still closes it', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();
    await stackPanel();

    fireEvent.keyDown(screen.getByTestId('ask-dock-close'), { key: 'Escape' });

    expect(dock()).toBeNull();
  });
});

describe('`/` and the masthead field while a panel is stacked', () => {
  it('`/` goes Back to Ask first, then focuses the question field, which is no longer inert', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();
    await stackPanel();
    screen.getByTestId('probe-panel-button').focus();

    fireEvent.keyDown(document.body, { key: '/' });

    expect(spies.back).toHaveBeenCalledTimes(1);
    expect(body()).not.toHaveAttribute('inert');
    expect(screen.getByTestId('ask-input')).toHaveFocus();
  });

  it('the masthead field (in the map view\'s header) does the same', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();
    await stackPanel();

    fireEvent.click(field());

    expect(spies.back).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('ask-input')).toHaveFocus();
  });

  it('with no panel stacked it is only the focus, as before: nothing is called', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();

    fireEvent.keyDown(document.body, { key: '/' });

    expect(spies.back).not.toHaveBeenCalled();
    expect(screen.getByTestId('ask-input')).toHaveFocus();
  });
});

describe('a dock that opens over a place', () => {
  it('mounts without taking focus: the reader asked for the place, not the field', async () => {
    probeOptions = { placeOpen: true };
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await screen.findByTestId('ask-field');
    openMapView();

    fireEvent.click(field());
    await screen.findByTestId('ask-dock');

    expect(screen.getByTestId('ask-input')).not.toHaveFocus();
  });

  it('and with no place up it focuses the field, as it always did', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await screen.findByTestId('ask-field');
    openMapView();

    fireEvent.click(field());
    await screen.findByTestId('ask-dock');

    expect(screen.getByTestId('ask-input')).toHaveFocus();
  });
});

describe('a pick card beside the Map', () => {
  async function askOne() {
    ask.mockResolvedValue(ownResponse());
    await userEvent.type(screen.getByTestId('ask-input'), 'Best at dawn?{Enter}');
    return screen.findByTestId('ask-picks');
  }

  it('goes through the Map\'s door with the button pressed, and does not choose the pick itself', async () => {
    probeOptions = { pickDoor: true };
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();
    await askOne();

    const card = screen.getByTestId('ask-pick-select-1');
    fireEvent.click(card);

    expect(spies.pick).toHaveBeenCalledTimes(1);
    expect(spies.pick).toHaveBeenCalledWith(1, { opener: card });
    // The door owns the choice (it opens the place and tells Ask), so the card is not also chosen here.
    expect(card).not.toHaveAttribute('aria-current');
  });

  it('with no door (Ask beside Plan, or no map) only chooses the pick', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <MapProbe /> } });
    await openMapAndDock();
    await askOne();

    fireEvent.click(screen.getByTestId('ask-pick-select-1'));

    expect(spies.pick).not.toHaveBeenCalled();
    expect(screen.getByTestId('ask-pick-select-1')).toHaveAttribute('aria-current', 'true');
  });
});
