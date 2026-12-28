/**
 * The spot list's dialog across filter presses and polls: what the reader chose stays, the live count and the scroll
 * list are the same nodes (a status inserted with its words is not announced), a card that stays is the same node, and
 * the card's accessible name reads in one order.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import WindowSpotSheet from '../components/WindowSpotSheet.jsx';
import { withFavourites } from './favouritesKit.jsx';

const spot = (locationId, locationName, rating, extra = {}) => ({
  key: String(locationId), locationId, locationName, regionName: 'Northumberland', rating, driveMinutes: 30, distanceMiles: 21, ...extra,
});
const spots = () => [spot(1, 'Bamburgh', 4), spot(2, 'Craster', 3), spot(3, 'Alnmouth', 2)];

const sheet = (props = {}) => (
  <WindowSpotSheet
    card={{ kicker: 'Tonight', when: 'Sunset', time: '20:41', allSpots: spots() }}
    barTierId="45"
    barFloorId="any"
    onClose={() => {}}
    {...props}
  />
);

const press = (group, name) => fireEvent.click(within(screen.getByTestId(group)).getByRole('button', { name }));
const names = () => screen.getAllByTestId('window-spot').map((card) => card.getAttribute('data-rating'));
const card = (name) => screen.getByRole('button', { name: new RegExp(name) });

describe('WindowSpotSheet across presses and polls', () => {
  it('keeps the list and its live count as the same nodes, through an empty list and back', () => {
    // Nothing here is worth it, so that floor empties the list and Maybe and up does not.
    const maybes = [spot(1, 'Bamburgh', 3), spot(2, 'Craster', 2)];
    render(sheet({ card: { kicker: 'Tonight', when: 'Sunset', time: '20:41', allSpots: maybes } }));
    const list = screen.getByTestId('window-spot-sheet-list');
    const count = screen.getByRole('status');
    const kept = card('Bamburgh');

    press('window-spot-sheet-rating', 'Maybe and up');
    expect(card('Bamburgh')).toBe(kept);
    press('window-spot-sheet-rating', 'Worth it');

    expect(screen.getByTestId('window-spot-sheet-empty')).toBeInTheDocument();
    expect(screen.getByTestId('window-spot-sheet-list')).toBe(list);
    expect(screen.getByRole('status')).toBe(count);

    press('window-spot-sheet-rating', /any/i);

    expect(card('Bamburgh')).toBeInTheDocument();
    expect(screen.getByTestId('window-spot-sheet-list')).toBe(list);
    expect(screen.getByRole('status')).toBe(count);
  });

  it('keeps a card node, and focus on it, when a filter drops the cards above it', () => {
    const far = [spot(1, 'Bamburgh', 5, { driveMinutes: 90 }), spot(2, 'Craster', 3)];
    render(sheet({ barTierId: 'any', card: { when: 'Sunset', allSpots: far, reachMeasured: true } }));
    const craster = card('Craster');
    craster.focus();

    press('window-spot-sheet-reach', /45/);

    expect(screen.queryByRole('button', { name: /Bamburgh/ })).toBeNull();
    expect(card('Craster')).toBe(craster);
    expect(craster).toHaveFocus();
  });

  it('keeps the reader\'s own floor when a poll brings a new card', () => {
    const view = render(sheet());
    press('window-spot-sheet-rating', 'Worth it');

    view.rerender(sheet());

    expect(names()).toStrictEqual(['4']);
    expect(within(screen.getByTestId('window-spot-sheet-rating')).getByRole('button', { name: 'Worth it' }))
      .toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the focus on the pressed chip', () => {
    render(sheet());
    const chip = within(screen.getByTestId('window-spot-sheet-rating')).getByRole('button', { name: 'Worth it' });
    chip.focus();

    fireEvent.click(chip);

    expect(chip).toHaveFocus();
    expect(chip).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the card nodes under the warning lens when a poll re-rates and re-orders them', () => {
    const warnIds = new Set([2, 3]);
    const view = render(sheet({ warnIds }));
    const craster = card('Craster');

    const polled = [spot(1, 'Bamburgh', 4), spot(2, 'Craster', 3), spot(3, 'Alnmouth', 5)];
    view.rerender(sheet({ warnIds, card: { when: 'Sunset', allSpots: polled } }));

    expect(card('Craster')).toBe(craster);
    expect(screen.getAllByTestId('window-spot')[1]).toBe(craster);
  });

  it('names a bookmarked, rated card in one order: place, bookmarked, word, region, drive, door', () => {
    render(withFavourites(sheet(), { places: [1] }));

    expect(screen.getAllByTestId('window-spot')[0])
      .toHaveAccessibleName('Bamburgh, bookmarkedWorth itNorthumberland🚗 30 min, 21 miOpen on map ›');
  });

  it('names an outside card with where it lies and no stars', () => {
    render(sheet({ card: { when: 'Sunset', allSpots: [spot(7, 'Seahouses', 4, { gated: true })] } }));

    expect(screen.getByTestId('window-spot'))
      .toHaveAccessibleName('Seahousesoutside your sub-regionsNorthumberland🚗 30 min, 21 miOpen on map ›');
  });
});
