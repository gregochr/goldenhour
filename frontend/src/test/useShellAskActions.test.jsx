import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  cleanup, fireEvent, render, renderHook, screen,
} from '@testing-library/react';
import useShellAskActions from '../hooks/useShellAskActions.jsx';
import { ASK_SHEET_LABEL } from '../components/ask/askIds.js';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const PLACE = { id: 7, name: 'Whitby', lat: 54.49, lon: -0.61 };
const CARD = {
  rank: 1, name: 'Whitby', locationId: 7, date: '2026-10-06', targetType: 'SUNRISE',
};
const TRIGGER = document.createElement('button');

const inputs = (over = {}) => ({
  ask: { selectPick: vi.fn() },
  mapOpen: false,
  mapPane: <div />,
  askSheetShown: false,
  closeAskSheet: vi.fn(),
  openMap: vi.fn(),
  closeShellLayers: vi.fn(),
  onOpenMapTab: vi.fn(),
  onSetPostcode: vi.fn(),
  onOpenSettings: vi.fn(),
  askRestoreFallback: vi.fn(),
  askTriggerRef: { current: TRIGGER },
  shellRef: { current: document.createElement('div') },
  locations: [PLACE],
  ...over,
});

const mount = (over) => {
  const given = inputs(over);
  const { result } = renderHook(() => useShellAskActions(given));
  return { ...result.current, given };
};

const press = (actions) => {
  render(actions.askPickActions(CARD));
  fireEvent.click(screen.getByTestId('ask-show-on-map-1'));
};

const dialog = (label) => {
  const node = document.createElement('div');
  node.setAttribute('role', 'dialog');
  node.setAttribute('aria-label', label);
  document.body.appendChild(node);
};

describe('useShellAskActions — the pick card\'s own button', () => {
  it('selects the pick and opens the map, naming the place', () => {
    const actions = mount();

    press(actions);

    expect(actions.given.ask.selectPick).toHaveBeenCalledWith(1);
    expect(actions.given.openMap).toHaveBeenCalledWith({ from: null });
    expect(screen.getByRole('button', { name: 'Show on map — Whitby' })).toBeInTheDocument();
  });

  it('over an open map only closes the sheet', () => {
    const actions = mount({ mapOpen: true, askSheetShown: true });

    press(actions);

    expect(actions.given.closeAskSheet).toHaveBeenCalled();
    expect(actions.given.openMap).not.toHaveBeenCalled();
  });

  it.each([
    ['there is no map pane', { mapPane: null }],
    ['the map is open and no sheet covers it', { mapOpen: true }],
  ])('is not offered when %s', (_name, over) => {
    expect(mount(over).askPickActions(CARD)).toBeNull();
  });
});

describe('useShellAskActions — "Plan this"', () => {
  it('opens the map on the pick\'s window and place, focus returning to the pressed control', () => {
    const actions = mount();
    const pressed = document.createElement('button');

    actions.askPlanActions.showOnMap(CARD, pressed);

    expect(actions.given.openMap).toHaveBeenCalledWith({
      window: { date: CARD.date, eventType: 'SUNRISE' },
      focus: { kind: 'location', id: 7, name: 'Whitby' },
      from: pressed,
    });
  });

  it('from Ask\'s sheet, which the press closes, returns to the Ask entry', () => {
    const actions = mount({ askSheetShown: true });
    dialog(ASK_SHEET_LABEL);

    actions.askPlanActions.showOnMap({ ...CARD, locationId: undefined });

    const [[request]] = actions.given.openMap.mock.calls;
    expect(request.from()).toBe(TRIGGER);
    expect(request.focus.id).toBeNull();
  });

  it.each([
    ['Ask\'s sheet is not up', { askSheetShown: false }, ASK_SHEET_LABEL],
    ['it is another dialog', { askSheetShown: true }, 'Something else'],
  ])('refuses a foreign dialog when %s', (_name, over, label) => {
    const actions = mount(over);
    dialog(label);

    actions.askPlanActions.showOnMap(CARD);

    expect(actions.given.openMap).not.toHaveBeenCalled();
  });

  it('offers the map only with a door and a pane, for a place the roster can show', () => {
    expect(mount({ onOpenMapTab: null }).askPlanActions.showOnMap).toBeUndefined();
    expect(mount({ mapPane: null }).askPlanActions.showOnMap).toBeUndefined();
    expect(mount().askPlanActions.canShow(CARD)).toBe(true);
    expect(mount({ locations: [] }).askPlanActions.canShow(CARD)).toBe(false);
    expect(mount({ onOpenMapTab: null }).askPlanActions.canShow(CARD)).toBe(false);
  });

  it.each([
    ['the postcode route', {}, 'onSetPostcode'],
    ['settings without one', { onSetPostcode: undefined }, 'onOpenSettings'],
  ])('closes the layers, then takes %s with Ask\'s return address', (_name, over, route) => {
    const actions = mount(over);

    actions.askPlanActions.setPostcode();

    expect(actions.given.closeShellLayers).toHaveBeenCalled();
    expect(actions.given[route]).toHaveBeenCalledWith(actions.given.askRestoreFallback);
  });
});
