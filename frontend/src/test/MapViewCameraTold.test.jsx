/**
 * What `MapView` tells its two framing cameras: Ask's fit whether to leave the docked panel's room, and the area fit
 * which changes are the reader's own. The cameras are stubbed; `AskCameraController.test.jsx` and
 * `HeatBoundsController.test.jsx` pin what they do with it.
 */
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { screen, act } from '@testing-library/react';
import { createCoverStore } from '../context/AskPlaceSlotContext.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { mapViewState } from './mapViewMocks.jsx';
import {
  TODAY, TOMORROW, CARD, cardsByKey, heatProp,
} from './mapViewGlanceFixtures.js';

const told = vi.hoisted(() => ({
  screen: null, slot: null, panelRoom: null, area: null,
}));
vi.mock('../context/MapScreenContext.jsx', () => ({ useMapScreen: () => told.screen }));
vi.mock('../context/AskPlaceSlotContext.jsx', async (importOriginal) => ({
  ...(await importOriginal()), useAskPlaceSlot: () => told.slot,
}));
vi.mock('../components/map/AskCameraController.jsx', () => ({
  default: (props) => { told.panelRoom = props.panelRoom; return null; },
}));
vi.mock('../components/map/camera/HeatBoundsController.jsx', () => ({
  default: (props) => { told.area = props; return null; },
}));

const { renderMap } = installGlanceHooks();

/** A plain window door, naming no place or subject of its own. */
const DOOR = Object.freeze({ source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET' });
const selected = () => screen.queryByTestId('probe-callout-name')?.textContent ?? null;
/** The door's window is not the one on screen yet, so its best bet waits. */
const WAITING = { autoEventType: 'SUNRISE', date: TOMORROW };

beforeEach(() => {
  told.screen = {
    open: true, publishRoute: vi.fn(), publishHeader: vi.fn(), publishEscape: vi.fn(), publishStep: vi.fn(),
  };
});
afterEach(() => {
  told.slot?.node.remove();
  told.slot = null;
});

describe('what Ask\'s fit is told about the docked panel', () => {
  const room = () => told.panelRoom();

  it('leaves room for a panel that is up', async () => {
    await renderMap({ planHandoff: DOOR });
    expect(selected()).toBe('Wastwater');
    expect(room()).toBe(true);
  });

  it('leaves none on a phone with a place up, which has no docked panel', async () => {
    mapViewState.isMobile = true;
    await renderMap({ planHandoff: { ...DOOR, locationName: 'Wastwater' } });
    expect(selected()).toBe('Wastwater');
    expect(room()).toBe(false);
  });

  it('leaves none on a phone for a plain door, whose best bet never opens there', async () => {
    mapViewState.isMobile = true;
    await renderMap({ planHandoff: DOOR, ...WAITING });
    expect(room()).toBe(false);
  });

  it('leaves room for a best bet still waiting for its window', async () => {
    await renderMap({ planHandoff: DOOR, ...WAITING });
    expect(selected()).toBeNull();
    expect(room()).toBe(true);
  });

  it('leaves none for a best bet that would stack over Ask', async () => {
    const ref = (current) => ({ current });
    const node = document.body.appendChild(document.createElement('div'));
    told.slot = { band: 'desktop', node, cover: createCoverStore(), pickRef: ref(null), backRef: ref(null), placeOpenRef: ref(false) };
    await renderMap({ planHandoff: DOOR, ...WAITING });
    expect(room()).toBe(false);
  });

  it('leaves none once the arrival is spent, even for a pick that lands afterwards', async () => {
    const view = await renderMap({ planHandoff: DOOR, windowCardsByKey: cardsByKey({ ...CARD, pick: null }) });
    await view.again({ windowCardsByKey: cardsByKey() });
    expect(selected()).toBeNull();
    expect(room()).toBe(false);
  });

  it('leaves none when no place will open', async () => {
    await renderMap({ planHandoff: DOOR, windowCardsByKey: cardsByKey({ ...CARD, pick: null }) });
    expect(room()).toBe(false);
  });
});

describe('what the area fit is told', () => {
  it('marks the reader\'s own changes, with the clocks of the app\'s own moves', async () => {
    const heat = { ...heatProp(), framingMark: 'home|0' };
    const view = await renderMap({ planHandoff: DOOR, heat });
    expect(told.area.readerMark).toBe('home|0');
    expect(told.area.ownMoveUntil).toHaveLength(2);

    await view.again({ heat: { ...heat, framingMark: 'home|1' } });

    expect(told.area.readerMark).toBe('home|1');
  });

  it('passes each door\'s nonce, and none for a withdrawn one', async () => {
    const view = await renderMap({ planHandoff: DOOR });
    expect(told.area.doorNonce).toBe(1);
    await view.again({ planHandoff: { ...DOOR, nonce: 2 } });
    expect(told.area.doorNonce).toBe(2);
    await view.again({ planHandoff: null });
    expect(told.area.doorNonce).toBeNull();
    await view.again({ planHandoff: { ...DOOR, source: 'map', nonce: 3 } });
    expect(told.area.doorNonce).toBeNull();
  });

  // The best bet on arrival is the door's, not a tap: a door with no frame of its own is still completed by late data.
  it('moves the tap mark for each place the reader taps, and not for the best bet', async () => {
    await renderMap({ planHandoff: DOOR });
    expect(selected()).toBe('Wastwater');
    expect(told.area.tappedMark).toBe(0);

    const tap = () => act(async () => { mapViewState.labelProps.onSelect('Tynemouth'); });
    await tap();
    await tap();

    expect(told.area.tappedMark).toBe(2);
  });
});
