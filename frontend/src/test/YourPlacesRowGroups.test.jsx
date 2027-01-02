/**
 * Places that would print the same line share it: one flat list, the line once as a lead, every button still speaking its
 * own name and line.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

import YourPlacesRow from '../components/YourPlacesRow.jsx';
import { fetchAreaOutlook } from '../api/areasApi.js';
import { buildScoreIndex } from '../utils/locationSheet.js';
import { withFavourites } from './favouritesKit.jsx';

vi.mock('../api/areasApi.js', () => ({ fetchAreaOutlook: vi.fn(), fetchAreaDirectory: vi.fn() }));

const WINDOWS = [{ key: '2026-10-05:SUNSET', date: '2026-10-05', targetType: 'SUNSET', label: 'Mon sunset' }];
const NAMES = ['Bamburgh', 'Craster', 'Crimdon', 'Seaham', 'Whitby'];
const SPOTS = NAMES.map((name, i) => ({ id: i + 1, name }));
const rated = (ratings) => buildScoreIndex(Object.entries(ratings).map(([id, rating]) => ({
  locationId: Number(id), locationName: NAMES[id - 1], date: '2026-10-05', targetType: 'SUNSET', rating,
})));

const view = (ratings, places = Object.keys(ratings).map(Number)) => withFavourites(
  <YourPlacesRow
    spots={[...SPOTS]}
    windows={[...WINDOWS]}
    scoreIndex={rated(ratings)}
    reachById={new Map()}
    allowedLocationIds={null}
    onOpenWindow={vi.fn()}
    onOpenPlace={vi.fn()}
    onOpenArea={vi.fn()}
  />,
  { places },
);

const items = () => screen.getAllByRole('listitem');
const chips = () => screen.getAllByTestId('your-places-chip');
const leads = () => screen.queryAllByTestId('your-places-lead').map((lead) => lead.textContent.replace(/\s+/g, ' '));

beforeEach(() => fetchAreaOutlook.mockReset().mockResolvedValue([]));

describe('YourPlacesRow grouping', () => {
  it('prints a line shared by neighbours once, as a lead before the first of them, in one flat list', () => {
    render(view({ 1: 4, 2: 4, 3: 4 }));

    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(items()).toHaveLength(3);
    expect(leads()).toEqual(['Mon sunset · Worth it:']);
    expect(screen.getByTestId('your-places-lead')).toHaveAttribute('aria-hidden', 'true');
    expect(items()[0]).toContainElement(screen.getByTestId('your-places-lead'));
    screen.getAllByTestId('your-places-detail').forEach((detail) => expect(detail).toHaveClass('sr-only'));
  });

  it('still names every button with its own line', () => {
    render(view({ 1: 4, 2: 4 }));

    chips().forEach((chip, i) => expect(chip).toHaveAccessibleName(`${NAMES[i]}, Mon sunset, Worth it`));
  });

  it('separates the names with a mark, none after the last', () => {
    render(view({ 1: 4, 2: 4, 3: 4 }));

    expect(items().map((item) => item.querySelector('.wf-yp-sep')?.textContent ?? '')).toEqual(['·', '·', '']);
    items().forEach((item) => expect(item.querySelector('[aria-hidden="true"].wf-yp-chip')).toBeNull());
  });

  it('keeps Standout apart from Worth it, and a lone place as it was', () => {
    render(view({ 1: 5, 2: 5, 3: 4 }));

    expect(leads()).toEqual(['Mon sunset · Standout, Worth it:']);
    const alone = chips()[2];
    expect(alone.closest('li')).not.toHaveAttribute('data-grouped');
    expect(alone.querySelector('.wf-yp-detail')).not.toHaveClass('sr-only');
    // The group after it starts its own line on a phone, and so does what follows it.
    expect(alone.closest('li')).toHaveAttribute('data-break', 'true');
  });

  it('starts every group, singles included, on its own line once anything is grouped', () => {
    render(view({ 1: 4, 2: 4, 3: 3, 4: 2 }));

    expect(items().map((item) => item.getAttribute('data-break'))).toEqual([null, null, 'true', 'true']);
  });

  it('keeps each name and the separator after it in one box, the button first', () => {
    render(view({ 1: 4, 2: 4 }));

    const pair = items()[0].querySelector('.wf-yp-pair');
    expect([...pair.children]).toStrictEqual([chips()[0], pair.querySelector('.wf-yp-sep')]);
  });

  it('groups quiet lines, with the quiet ink on the whole group', () => {
    render(view({ 1: 2, 2: 2, 3: 1 }));

    expect(leads()).toEqual(['nothing better than Poor:']);
    expect(screen.getByTestId('your-places-lead')).toHaveClass('wf-yp-quiet');
    chips().forEach((chip) => expect(chip).toHaveClass('wf-yp-quiet'));
  });

  it('draws nothing of the grouping when no two neighbours agree', () => {
    render(view({ 1: 4, 2: 3 }));

    expect(screen.getByTestId('your-places-row')).not.toHaveAttribute('data-grouped');
    expect(leads()).toEqual([]);
    expect(document.querySelector('.wf-yp-sep')).toBeNull();
    items().forEach((item) => expect(item).not.toHaveAttribute('data-break'));
  });

  it('keeps the button nodes when a re-rank forms or breaks a group', () => {
    const { rerender } = render(view({ 1: 4, 2: 3 }));
    const [bamburgh, craster] = chips();
    craster.focus();

    rerender(view({ 1: 4, 2: 4 }));
    expect(chips()).toStrictEqual([bamburgh, craster]);
    expect(craster).toHaveFocus();

    rerender(view({ 1: 3, 2: 4 }));
    expect(chips()).toStrictEqual([craster, bamburgh]);
    expect(craster).toHaveFocus();
  });
});
