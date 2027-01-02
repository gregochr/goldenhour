import { describe, it, expect } from 'vitest';
import { buildPlacePlacement } from '../utils/mapPlacePlacement.js';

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
  ...over,
});

describe('buildPlacePlacement', () => {
  it('docks the panel at the map edge', () => {
    expect(place()).toMatchObject({ placePanelAny: true, placePanelOpen: true, stackNode: null });
  });

  it('draws no panel on a phone', () => {
    expect(place({ isMobile: true })).toMatchObject({ placePanelAny: false });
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
    expect(place({ placeSlot: SLOT })).toMatchObject({ placePanelOpen: false });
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
});
