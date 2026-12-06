import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import LocationFourDaySheet from '../components/LocationFourDaySheet.jsx';
import { FavouritesContext } from '../context/FavouritesContext.jsx';
import { favouritesValue } from './favouritesKit.jsx';

/**
 * Which id the sheet's bookmark toggle is given: the heat spot's own, else the roster record's, else none (and then no
 * toggle at all).
 *
 * <p><b>What breaks if these fail:</b> a place reached before its heat spot has an id (Plan search before the roster
 * joined) can no longer be bookmarked, or a bookmark is written against the wrong place.
 */

const draw = (spot, location) => {
  const favourites = favouritesValue();
  render(
    <FavouritesContext.Provider value={favourites}>
      <LocationFourDaySheet spot={spot} windows={[]} location={location} onClose={() => {}} />
    </FavouritesContext.Provider>,
  );
  return favourites;
};

describe('LocationFourDaySheet — the bookmark toggle\'s id', () => {
  it('uses the heat spot\'s own id', () => {
    const favourites = draw({ id: 7, name: 'Bamburgh' }, { id: 99, name: 'Bamburgh' });
    fireEvent.click(screen.getByTestId('location-sheet-favourite'));
    expect(favourites.toggle).toHaveBeenCalledTimes(1);
    expect(favourites.toggle).toHaveBeenCalledWith('place', 7, 'Bamburgh');
  });

  it('falls back to the roster record\'s id when the heat spot has none', () => {
    const favourites = draw({ name: 'Bamburgh' }, { id: 99, name: 'Bamburgh' });
    fireEvent.click(screen.getByTestId('location-sheet-favourite'));
    expect(favourites.toggle).toHaveBeenCalledWith('place', 99, 'Bamburgh');
  });

  it('draws no toggle when neither names an id', () => {
    draw({ name: 'Bamburgh' }, { name: 'Bamburgh' });
    expect(screen.queryByTestId('location-sheet-favourite')).toBeNull();
  });

  it('draws no toggle, and does not throw, with no roster record and a heat spot with no id', () => {
    draw({ name: 'Bamburgh' }, null);
    expect(screen.queryByTestId('location-sheet-favourite')).toBeNull();
  });

  it('uses the roster record\'s id when there is no heat spot at all', () => {
    const favourites = draw(null, { id: 99, name: 'Bamburgh' });
    fireEvent.click(screen.getByTestId('location-sheet-favourite'));
    expect(favourites.toggle).toHaveBeenCalledWith('place', 99, '');
  });
});
