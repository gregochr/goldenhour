/**
 * The "Where, in PhotoCast" section as it draws inside a warning in full (weather-warnings-plan.md section 16.3).
 *
 * <p>What breaks if these fail: the region list loses its cap or its "+N more regions" reveal, an older payload prints
 * an empty list, the no-place case reads as a broken list, the reader's bookmarks are named for a Lite reader or for
 * a place the warning does not cover, the Met Office area names go missing, or the section lands after the update text.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { WindowWarningsBody } from '../components/WindowWarningsBody.jsx';

import { WarningDetail } from '../components/WindowWarningsBody.jsx';
import { withFavourites } from './favouritesKit.jsx';
import { warning } from './warningsFixture.js';

const LOCATIONS = [
  { id: 1, name: 'Tynemouth' },
  { id: 2, name: 'Angel of the North' },
  { id: 3, name: 'Bamburgh' },
];
const REGIONS = [
  { id: 1, name: 'Northumberland', placeCount: 2 },
  { id: 2, name: 'Tyne & Wear', placeCount: 1 },
];
const W = warning({
  locationIds: [1, 2, 3],
  regions: REGIONS,
  affectedAreas: ['NE', 'YH'],
  affectedAreaNames: ['North East England', 'Yorkshire & Humber'],
  updated: true,
  updateDescription: 'Extended south.',
});

const draw = (ui, favourites) => render(favourites ? withFavourites(ui, favourites) : ui);

describe('WarningWhere', () => {
  it('lists the served regions with their place counts, right after the headline and before what changed', () => {
    draw(<WarningDetail warning={W} locations={LOCATIONS} />);
    const where = screen.getByTestId('window-warning-where');
    expect(within(where).getByRole('heading', { level: 4 })).toHaveTextContent('Where, in PhotoCast');
    const rows = within(screen.getByTestId('window-warning-regions')).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual(['Northumberland2 places', 'Tyne & Wear1 place']);
    expect(within(where).queryByRole('button')).toBeNull();
    const order = [screen.getByTestId('window-warning-headline'), where, screen.getByTestId('window-warning-update')];
    order.slice(1).forEach((node, i) => {
      expect(order[i].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('shows six rows and reveals the rest with "+N more regions", which then removes itself', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `Region ${i + 1}`, placeCount: 8 - i }));
    draw(<WarningDetail warning={{ ...W, regions: many }} locations={LOCATIONS} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    fireEvent.click(screen.getByTestId('window-warning-regions-more'));
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    expect(screen.queryByTestId('window-warning-regions-more')).toBeNull();
  });

  it('moves focus to the first revealed row when "+N more regions" removes itself', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `Region ${i + 1}`, placeCount: 8 - i }));
    draw(<WarningDetail warning={{ ...W, regions: many }} locations={LOCATIONS} />);
    fireEvent.click(screen.getByTestId('window-warning-regions-more'));
    const rows = screen.getAllByRole('listitem');
    expect(rows[6]).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(rows[6]);
    expect(rows[5]).not.toHaveAttribute('tabindex');
  });

  it('starts again at six rows when the warning shown changes', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `Region ${i + 1}`, placeCount: 1 }));
    const first = { ...W, warningId: 'a', regions: many };
    const { rerender } = render(<WindowWarningsBody warnings={[first]} showFooter={false} />);
    fireEvent.click(screen.getByTestId('window-warning-regions-more'));
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    rerender(<WindowWarningsBody warnings={[{ ...first, warningId: 'b' }]} showFooter={false} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
  });

  it('prints a region without a count when the count is missing', () => {
    draw(<WarningDetail warning={{ ...W, regions: [{ id: 1, name: 'Lakes' }] }} locations={LOCATIONS} />);
    expect(screen.getByTestId('window-warning-regions')).toHaveTextContent(/^Lakes$/);
  });

  it('puts the matrix on its own line below the text on a phone only (max-sm), leaving larger screens as they were', () => {
    draw(<WarningDetail warning={W} locations={LOCATIONS} />);
    const article = screen.getByTestId('window-warning');
    expect(article).toHaveClass('max-sm:flex-col', 'flex-wrap');
  });

  it('says "+1 more region" in the singular', () => {
    const seven = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, name: `Region ${i + 1}`, placeCount: 1 }));
    draw(<WarningDetail warning={{ ...W, regions: seven }} locations={LOCATIONS} />);
    expect(screen.getByTestId('window-warning-regions-more')).toHaveTextContent('+1 more region');
  });

  it('says "Outside PhotoCast\'s regions" for an empty list and keeps the Met Office areas', () => {
    draw(<WarningDetail warning={{ ...W, regions: [] }} locations={LOCATIONS} />);
    expect(screen.getByTestId('window-warning-outside')).toHaveTextContent("Outside PhotoCast's regions");
    expect(screen.queryByTestId('window-warning-regions')).toBeNull();
    expect(screen.getByTestId('window-warning-areas')).toBeInTheDocument();
  });

  it('draws no list for an older payload without regions, but still the areas', () => {
    const older = { ...W };
    delete older.regions;
    draw(<WarningDetail warning={older} locations={LOCATIONS} />);
    expect(screen.queryByTestId('window-warning-regions')).toBeNull();
    expect(screen.queryByTestId('window-warning-outside')).toBeNull();
    expect(screen.getByTestId('window-warning-areas')).toHaveTextContent('Met Office areas: North East England, Yorkshire & Humber.');
  });

  it('draws nothing at all when there is neither a region list, an Includes line nor an area', () => {
    const bare = warning({ locationIds: [1], affectedAreas: [] });
    draw(<WarningDetail warning={bare} locations={LOCATIONS} />);
    expect(screen.queryByTestId('window-warning-where')).toBeNull();
  });

  it('falls back to the area codes when the names are absent', () => {
    draw(<WarningDetail warning={{ ...W, affectedAreaNames: undefined }} locations={LOCATIONS} />);
    expect(screen.getByTestId('window-warning-areas')).toHaveTextContent('Met Office areas: NE, YH.');
  });

  it('names the open place for every role, with no favourites provider', () => {
    draw(<WarningDetail warning={W} locations={LOCATIONS} openPlaceId={1} />);
    expect(screen.getByTestId('window-warning-includes')).toHaveTextContent('Includes Tynemouth (open now).');
  });

  it('adds a Pro reader\'s bookmarked places that are covered, in the stronger weight', () => {
    draw(
      <WarningDetail warning={W} locations={LOCATIONS} openPlaceId={1} />,
      { places: [1, 2, 3, 99] },
    );
    const line = screen.getByTestId('window-warning-includes');
    expect(line).toHaveTextContent('Includes Tynemouth (open now) and your places Angel of the North, Bamburgh.');
    expect(within(line).getByText('Angel of the North')).toHaveClass('font-medium');
    expect(within(line).queryByRole('button')).toBeNull();
  });

  it('names no bookmarks for a Lite reader (locked) and no Pro pill anywhere', () => {
    draw(<WarningDetail warning={W} locations={LOCATIONS} />, { status: 'locked', places: [2] });
    expect(screen.queryByTestId('window-warning-includes')).toBeNull();
    expect(screen.queryByText(/pro/i)).toBeNull();
  });

  it('leaves the Includes line out when no bookmark is covered', () => {
    draw(<WarningDetail warning={W} locations={LOCATIONS} />, { places: [77] });
    expect(screen.queryByTestId('window-warning-includes')).toBeNull();
  });
});


describe('WarningWhere: the doors onto the Map (weather-warnings-plan.md section 16.6, WW3)', () => {
  const doorRows = () => screen.getAllByTestId('window-warning-region-door');

  it('in place: region rows and "Pick out these N places" are quiet buttons with no mark, after the Met Office areas', () => {
    const onShow = vi.fn();
    draw(<WarningDetail warning={W} locations={LOCATIONS} placesDoor={{ view: false, onShow }} />);
    expect(doorRows().map((r) => r.textContent.replace(/, places on the map$/, ''))).toEqual([
      'Northumberland 2 places', 'Tyne & Wear 1 place',
    ]);
    doorRows().forEach((row) => expect(row.textContent).not.toContain('›'));
    const door = screen.getByTestId('window-warning-places-door');
    expect(door).toHaveTextContent('Pick out these 3 places');
    expect(door.textContent).not.toContain('›');
    const areas = screen.getByTestId('window-warning-areas');
    expect(areas.compareDocumentPosition(door) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(doorRows()[1]);
    expect(onShow).toHaveBeenLastCalledWith(2);
    fireEvent.click(door);
    expect(onShow).toHaveBeenLastCalledWith(null);
  });

  it('through the map door: the rows carry a trailing ›, and the closing button reads "These N places on the map ›"', () => {
    draw(<WarningDetail warning={W} locations={LOCATIONS} placesDoor={{ view: true, onShow: vi.fn() }} />);
    doorRows().forEach((row) => expect(row.textContent).toContain('›'));
    expect(screen.getByTestId('window-warning-places-door')).toHaveTextContent('These 3 places on the map ›');
  });

  it('says one place, singular', () => {
    draw(<WarningDetail warning={{ ...W, locationIds: [1] }} placesDoor={{ view: false, onShow: vi.fn() }} />);
    expect(screen.getByTestId('window-warning-places-door')).toHaveTextContent('Pick out these 1 place');
  });

  it('draws no door for a warning with nothing of ours inside, and none without a door given', () => {
    draw(<WarningDetail warning={{ ...W, locationIds: [] }} placesDoor={{ view: false, onShow: vi.fn() }} />);
    expect(screen.queryByTestId('window-warning-places-door')).toBeNull();
    expect(screen.queryAllByTestId('window-warning-region-door')).toHaveLength(0);
  });

  it('a region door\'s accessible name carries its visible words first, then says where it goes', () => {
    draw(<WarningDetail warning={W} locations={LOCATIONS} placesDoor={{ view: false, onShow: vi.fn() }} />);
    expect(doorRows()[0]).toHaveAccessibleName('Northumberland 2 places, places on the map');
  });
});
