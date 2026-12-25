import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PlanSearch from '../components/PlanSearch.jsx';

/**
 * The cursor across groups, what may move it, and what choosing a row does in what order.
 */
const LAKES = { id: 7, name: 'Lake District', baseName: 'Keswick', baseLat: 54.6, baseLon: -3.1 };
const AREAS = [{ id: 1, name: 'Lakeside Pier', locationCount: 3, aliases: [] }];
const LOCATIONS = [{ id: 2, name: 'Lakeview Point', regionName: 'Lake District' }];
const WINDOWS = ['04', '05', '06'].map((day) => ({
  key: `2026-08-${day}:SUNSET`, date: `2026-08-${day}`, targetType: 'SUNSET', dow: 'Tue',
  label: `Day ${day} Sunset`, time: '21:00', verdictLabel: 'Maybe', away: false,
}));

function draw(extra = {}) {
  const log = [];
  const record = (name) => vi.fn((value) => log.push([name, value]));
  const props = {
    windows: WINDOWS,
    regions: [LAKES],
    areas: AREAS,
    locations: LOCATIONS,
    onClose: record('close'),
    onPickWindow: record('window'),
    onPickRegion: record('region'),
    onPickArea: record('area'),
    onPickLocation: record('location'),
    ...extra,
  };
  const utils = render(<PlanSearch {...props} />);
  return { ...utils, props, log };
}

const input = () => screen.getByRole('combobox');
const type = (value) => fireEvent.change(input(), { target: { value } });
const press = (key) => fireEvent.keyDown(input(), { key });
const rows = () => screen.queryAllByRole('option');
const activeIndex = () => rows().findIndex((row) => row.dataset.active === 'true');

describe('PlanSearch — the cursor across groups', () => {
  it('walks every group with ↓ and wraps to the first, and ↑ wraps to the last', () => {
    draw();
    type('lake');
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label')).length).toBe(3);
    expect(rows().map((r) => r.dataset.kind)).toEqual(['region', 'area', 'location']);

    const seen = [activeIndex()];
    for (let step = 0; step < 3; step += 1) {
      press('ArrowDown');
      seen.push(activeIndex());
    }
    expect(seen).toEqual([0, 1, 2, 0]);
    press('ArrowUp');
    expect(activeIndex()).toBe(2);
    expect(rows()[2]).toHaveAttribute('aria-selected', 'true');
    expect(input()).toHaveAttribute('aria-activedescendant', rows()[2].id);
  });

  it('⚠️ stays where it is when the rows are rebuilt under an unchanged query', () => {
    const { rerender, props } = draw();
    press('ArrowDown');
    rerender(<PlanSearch {...props} windows={WINDOWS.map((w) => ({ ...w }))} />);
    expect(activeIndex()).toBe(1);
  });

  it('⚠️ goes back to the first row for a new query even where the old index still exists', () => {
    draw();
    type('lake');
    press('ArrowDown');
    type('lak');
    expect(rows().length).toBeGreaterThan(1);
    expect(activeIndex()).toBe(0);
  });

  it('prevents the default of the keys it acts on, and of no other', () => {
    draw();
    expect(press('ArrowDown')).toBe(false);
    expect(press('ArrowUp')).toBe(false);
    expect(press('a')).toBe(true);
    expect(press('Enter')).toBe(false);
  });

  it.each([
    [0, 'region', LAKES],
    [1, 'area', AREAS[0]],
    [2, 'location', LOCATIONS[0]],
  ])('Enter on row %i hands the %s over first and closes after', (steps, name, value) => {
    const { log } = draw();
    type('lake');
    for (let step = 0; step < steps; step += 1) press('ArrowDown');
    press('Enter');
    expect(log).toEqual([[name, value], ['close', undefined]]);
  });

  it('opens a window the same way, by its key', () => {
    const { log } = draw();
    press('Enter');
    expect(log).toEqual([['window', WINDOWS[0].key], ['close', undefined]]);
  });

  it('⚠️ says why a row cannot be chosen, on the row itself', () => {
    draw({ windows: [{ ...WINDOWS[0], away: true }] });
    expect(screen.getByTestId('plan-search-sub').textContent).toBe('Not forecast — away this day');
  });

  it('⚠️ keeps one live region, so a count that drops to none and back is announced', () => {
    draw();
    const live = screen.getByRole('status');
    type('zzzz');
    expect(screen.getByRole('status')).toBe(live);
    expect(live).toHaveTextContent('No results for zzzz');
    type('');
    expect(screen.getByRole('status')).toBe(live);
    expect(live).toHaveTextContent('3 results');
  });

  it('keeps the field, and its focus, through a result set that empties and refills', () => {
    draw();
    const field = input();
    type('zzzz');
    expect(rows()).toHaveLength(0);
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(field).not.toHaveAttribute('aria-activedescendant');
    type('');
    expect(input()).toBe(field);
    expect(document.activeElement).toBe(field);
  });

  it('⚠️ answers no Escape while another dialog is over it', () => {
    const { log } = draw({ stacked: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(log).toEqual([]);
  });
});
