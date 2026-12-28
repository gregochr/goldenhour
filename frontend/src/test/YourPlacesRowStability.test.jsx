/**
 * What must survive a re-render of Your places (the line above This week): the chips are the same nodes when figures
 * arrive or a poll hands over new arrays, a focused chip keeps focus, the Lite hint keeps its open upsell, and the
 * first save settles the hint once.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import YourPlacesRow from '../components/YourPlacesRow.jsx';
import { fetchAreaOutlook } from '../api/areasApi.js';
import { buildScoreIndex } from '../utils/locationSheet.js';
import { withFavourites } from './favouritesKit.jsx';

vi.mock('../api/areasApi.js', () => ({ fetchAreaOutlook: vi.fn(), fetchAreaDirectory: vi.fn() }));

const WINDOWS = [{ key: '2026-10-05:SUNSET', date: '2026-10-05', targetType: 'SUNSET', label: 'Mon sunset' }];
const SPOTS = [{ id: 1, name: 'Bamburgh' }, { id: 2, name: 'Craster' }];
const rated = (ratings) => buildScoreIndex(Object.entries(ratings).map(([id, rating]) => ({
  locationId: Number(id), locationName: SPOTS[id - 1].name, date: '2026-10-05', targetType: 'SUNSET', rating,
})));
const AREA = { id: 9, name: "Hadrian's Wall", kind: 'NAMED', locationIds: [1] };

const row = (options, extra = {}) => withFavourites(
  <YourPlacesRow
    spots={[...SPOTS]}
    windows={[...WINDOWS]}
    scoreIndex={rated({ 1: 4, 2: 3 })}
    reachById={new Map()}
    allowedLocationIds={null}
    onOpenWindow={vi.fn()}
    onOpenPlace={vi.fn()}
    onOpenArea={vi.fn()}
    {...extra}
  />,
  options,
);

const chips = () => screen.getAllByTestId('your-places-chip');

beforeEach(() => fetchAreaOutlook.mockReset().mockResolvedValue([]));

describe('YourPlacesRow across re-renders', () => {
  it('moves the same chip nodes when a poll re-ranks them, and keeps focus on the pressed one', () => {
    const view = render(row({ places: [1, 2] }));
    const [bamburgh, craster] = chips();
    craster.focus();

    view.rerender(row({ places: [1, 2] }, { scoreIndex: rated({ 1: 3, 2: 5 }) }));

    expect(chips()).toStrictEqual([craster, bamburgh]);
    expect(craster).toHaveFocus();
  });

  it('keeps the chip nodes when the area outlook lands after the first paint', async () => {
    let land;
    fetchAreaOutlook.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    render(row({ places: [1], areas: [9], bookmarkedAreas: [AREA] }));
    const [area, place] = chips();

    await act(async () => {
      land([{
        areaId: 9,
        windows: [{ date: '2026-10-05', targetType: 'SUNSET', ratedMembers: 1, totalMembers: 1, gatedMembers: 0, topRating: 5, topLocationId: 1 }],
      }]);
    });

    expect(chips()).toStrictEqual([area, place]);
    expect(area).toHaveAccessibleName("Hadrian's Wall, Mon sunset, Standout, Worth it");
  });

  it('keeps the Lite hint button, its open upsell and the focus inside it across a poll', () => {
    const view = render(row({ status: 'locked' }, { hintDue: true }));
    const trigger = screen.getByTestId('your-places-hint-button');
    fireEvent.click(trigger);
    const heading = screen.getByRole('heading', { name: 'Build your plan' });
    expect(heading).toHaveFocus();

    view.rerender(row({ status: 'locked' }, { hintDue: true }));

    expect(screen.getByTestId('your-places-hint-button')).toBe(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(heading).toHaveFocus();
  });

  it('settles the hint once for the first save, however often the row re-renders after it', () => {
    const onSettleHint = vi.fn();
    const view = render(row({}, { hintDue: true, onSettleHint }));

    view.rerender(row({ places: [1] }, { hintDue: true, onSettleHint }));
    view.rerender(row({ places: [1, 2] }, { hintDue: true, onSettleHint }));
    view.rerender(row({ places: [2] }, { hintDue: true, onSettleHint }));

    expect(onSettleHint).toHaveBeenCalledTimes(1);
  });

  it('keeps the hint away after a watched date is un-watched again, having settled it once', () => {
    const onSettleHint = vi.fn();
    const view = render(row({}, { hintDue: true, onSettleHint }));
    expect(screen.getByTestId('your-places-hint')).toBeInTheDocument();

    view.rerender(row({ dates: ['king-tide:2026-12-03'] }, { hintDue: true, onSettleHint }));
    view.rerender(row({}, { hintDue: true, onSettleHint }));

    expect(screen.queryByTestId('your-places-hint')).toBeNull();
    expect(onSettleHint).toHaveBeenCalledTimes(1);
  });
});
