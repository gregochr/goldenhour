/**
 * `MapView`'s Escape over a place panel stacked on Ask's column: what it forgets as it closes the panel. Pinned before
 * mapview-split-plan.md M23 moves the ladder. The column's offer is the shell's (`AskPlaceSlotContext`); the panel is a
 * probe that keeps the props it was handed.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import {
  TODAY, TOMORROW, heatProp, locations,
} from './mapViewGlanceFixtures.js';
import MapView from '../components/MapView.jsx';
import { AskPlaceSlotContext, createCoverStore } from '../context/AskPlaceSlotContext.jsx';

const panel = vi.hoisted(() => ({ props: null }));
vi.mock('../components/map/MapPlacePanel.jsx', () => ({
  default: (props) => {
    panel.props = props;
    return <b data-testid="probe-panel">{props.location?.name}</b>;
  },
}));

const DOOR = {
  source: 'map', eventType: 'SUNSET', date: TODAY, locationName: 'Bamburgh', nonce: 1,
};
const PICKS = [{
  rank: 1, locationId: 1, name: 'Bamburgh', label: 'Pick 1, Bamburgh', lat: 55.61, lon: -1.71, rating: 4,
}];

beforeEach(() => {
  localStorage.clear();
  mapViewState.role = 'PRO_USER';
  mapViewState.isMobile = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('Escape on a place panel a pick card opened', () => {
  it('forgets the card, so Back to Ask on a later panel for the same place goes to Ask\'s list', async () => {
    const stage = document.body.appendChild(document.createElement('div'));
    const slot = stage.appendChild(document.createElement('div'));
    const offer = {
      node: slot,
      dockShown: true,
      band: 'wide',
      publishNode: vi.fn(),
      cover: createCoverStore(),
      backRef: { current: null },
      pickRef: { current: null },
      placeOpenRef: { current: false },
    };
    const locs = locations();
    const element = (planHandoff) => (
      <AskPlaceSlotContext.Provider value={offer}>
        <MapView
          locations={locs}
          date={TODAY}
          forecastDates={[TODAY, TOMORROW]}
          autoEventType="SUNSET"
          heat={heatProp()}
          askPicks={PICKS}
          askAnswerId={5}
          onSelectAskPick={vi.fn()}
          planHandoff={planHandoff}
        />
      </AskPlaceSlotContext.Provider>
    );
    let view;
    await act(async () => { view = render(element(DOOR)); });
    const card = stage.appendChild(document.createElement('button'));
    await act(async () => { offer.pickRef.current(1, { opener: card }); });

    await act(async () => { fireEvent.keyDown(screen.getByTestId('wf-map-pane'), { key: 'Escape' }); });
    expect(screen.queryByTestId('probe-panel')).toBeNull();

    await act(async () => { view.rerender(element({ ...DOOR, nonce: 2 })); });
    const list = stage.appendChild(document.createElement('div'));
    list.setAttribute('data-testid', 'ask-dock-scroller');
    list.tabIndex = -1;
    await act(async () => { panel.props.onBackToAsk(); });

    expect(document.activeElement).toBe(list);
    stage.remove();
  });
});
