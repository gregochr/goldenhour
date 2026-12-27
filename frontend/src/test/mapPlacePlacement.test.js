import { describe, it, expect } from 'vitest';
import { buildPlacePlacement } from '../utils/mapPlacePlacement.js';
import { windowKey } from '../utils/windowKeys.js';

const SLOT = { node: { id: 'ask-slot' } };
const place = (over = {}) => buildPlacePlacement({
  isMobile: false,
  selectedLoc: { name: 'Kelso' },
  activeMapEvent: {},
  hideDayCard: false,
  placeBeside: false,
  mapScreen: null,
  panelShown: true,
  placeSlot: null,
  planHandoff: null,
  arrivalSpentNonce: { current: null },
  windowCardsByKey: null,
  locations: [],
  selectedLocationName: null,
  ...over,
});

describe('buildPlacePlacement', () => {
  it('docks the panel at the map edge', () => {
    expect(place()).toMatchObject({ placePanelAny: true, placePanelOpen: true, stackNode: null });
  });

  it('draws no panel on a phone', () => {
    expect(place({ isMobile: true })).toMatchObject({ placePanelAny: false, panelWouldDock: false });
  });

  it('draws no panel with nothing selected', () => {
    expect(place({ selectedLoc: null }).placePanelAny).toBe(false);
  });

  it('draws no panel with neither a window nor a hide card', () => {
    expect(place({ activeMapEvent: null }).placePanelAny).toBe(false);
  });

  it('draws a panel for a hide card with no window', () => {
    expect(place({ activeMapEvent: null, hideDayCard: true }).placePanelAny).toBe(true);
  });

  it("stacks the panel into Ask's slot", () => {
    const got = place({ placeSlot: SLOT });
    expect(got.stackNode).toBe(SLOT.node);
  });

  it('does not count a stacked panel as docked', () => {
    expect(place({ placeSlot: SLOT })).toMatchObject({ placePanelOpen: false, panelWouldDock: false });
  });

  it('docks while there is room for both columns', () => {
    expect(place({ placeSlot: SLOT, placeBeside: true }).stackNode).toBeNull();
  });

  it('docks while the map screen is closed', () => {
    expect(place({ placeSlot: SLOT, mapScreen: { open: false } }).stackNode).toBeNull();
  });

  it('docks while the pane is not shown', () => {
    expect(place({ placeSlot: SLOT, panelShown: false }).stackNode).toBeNull();
  });

  it('would stack before the slot has mounted', () => {
    expect(place().placeWouldStack).toBe(true);
  });

  describe('askPanelRoom', () => {
    const arriving = {
      selectedLoc: null,
      planHandoff: {
        source: 'plan', nonce: 4, date: '2026-01-15', eventType: 'SUNSET',
      },
      windowCardsByKey: new Map([[windowKey('2026-01-15', 'SUNSET'), { pick: { locationName: 'Kelso' } }]]),
      locations: [{ name: 'Kelso' }],
    };

    it('leaves room for a panel that is up', () => {
      expect(place().askPanelRoom()).toBe(true);
    });

    it('leaves none with nothing up or arriving', () => {
      expect(place({ selectedLoc: null }).askPanelRoom()).toBe(false);
    });

    it("leaves room for a door's place still to open", () => {
      expect(place(arriving).askPanelRoom()).toBe(true);
    });

    it('leaves none for a door to a window with no best bet', () => {
      expect(place({ ...arriving, windowCardsByKey: new Map() }).askPanelRoom()).toBe(false);
    });

    it('reads the spent arrival when it is asked', () => {
      const ref = { current: null };
      const got = place({ ...arriving, arrivalSpentNonce: ref });
      ref.current = 4;
      expect(got.askPanelRoom()).toBe(false);
    });

    it('leaves none for an arrival that would stack', () => {
      expect(place({ ...arriving, placeSlot: SLOT }).askPanelRoom()).toBe(false);
    });

    it('leaves none for a handoff from the map itself', () => {
      const planHandoff = { ...arriving.planHandoff, source: 'map' };
      expect(place({ ...arriving, planHandoff }).askPanelRoom()).toBe(false);
    });
  });
});
