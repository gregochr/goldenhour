import React from 'react';
import {
  describe, it, expect, vi,
} from 'vitest';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());

vi.mock('react-leaflet', async () => (await import('./mapLabelsKit.js')).reactLeafletMock());

import MapLabels from '../components/map/MapLabels.jsx';
import {
  renderLabels, setupLabelHarness,
} from './mapLabelsKit.js';

/**
 * The warning lens as the label layer draws it (weather-warnings-plan.md section 16.6, WW3): every chip kind says
 * whether its place is inside the picked-out warning, a faded one says so in its accessible name, and a covered stood
 * place is offered outside the budget. The fade itself is `warningLensCascade.test.jsx`'s (the real stylesheet).
 */

const spot = (name, lat, lng, over = {}) => ({
  name, lat, lng, rid: 'North East', rating: 3, bortleClass: null, driveMinutes: null, ...over,
});
const stoodPlace = (name, over = {}) => ({
  key: `@${name}`, name, lat: 55.0, lng: -1.4, reason: 'LOW_VISIBILITY', driveMinutes: 30, ...over,
});
const SEAS = {
  key: 'seas:1',
  locationId: 1,
  name: 'Bamburgh',
  label: 'Bamburgh',
  heightM: 3.2,
  lat: 55.6,
  lng: -1.7,
  ringed: false,
  day: { windowStart: '2026-10-22T16:00:00Z', windowEnd: '2026-10-22T18:00:00Z' },
};

const h = setupLabelHarness();

const mount = (props = {}) => renderLabels(h, <MapLabels spots={[]} {...props} />);
const chipNamed = (name) => [
  ...document.querySelectorAll('[data-testid="map-label-chip"], [data-testid="map-label-stood"]'),
].find((el) => (el.getAttribute('aria-label') ?? '').startsWith(name));

describe('MapLabels with the warning lens on', () => {
  const spots = [
    spot('Bamburgh', 55.6, -1.7, { warnIn: true }),
    spot('Whitby', 54.5, -0.6),
  ];

  it('marks every ordinary chip in or out, and a faded one says why in its name', async () => {
    await mount({ spots, warnCovered: new Set(['Bamburgh']) });
    expect(chipNamed('Bamburgh')).toHaveAttribute('data-warn', 'in');
    expect(chipNamed('Bamburgh')).toHaveAttribute('aria-label', 'Bamburgh, 3 star');
    expect(chipNamed('Whitby')).toHaveAttribute('data-warn', 'out');
    expect(chipNamed('Whitby')).toHaveAttribute('aria-label', 'Whitby, 3 star, not in this warning');
  });

  it('writes no attribute and changes no name while the lens is off', async () => {
    await mount({ spots });
    for (const name of ['Bamburgh', 'Whitby']) {
      expect(chipNamed(name)).not.toHaveAttribute('data-warn');
      expect(chipNamed(name).getAttribute('aria-label')).not.toContain('not in this warning');
    }
  });

  it('a gated chip outside the warning keeps its own words and adds the warning\'s once, never a second "outside"', async () => {
    await mount({
      spots: [spot('Whitby', 54.5, -0.6, { gated: true, rating: null })],
      warnCovered: new Set(['Bamburgh']),
    });
    const label = chipNamed('Whitby').getAttribute('aria-label');
    expect(label).toMatch(/not in this warning$/);
    expect(label.match(/outside/g)).toHaveLength(1);
  });

  it('a gated chip inside the warning is still gated and is not faded', async () => {
    await mount({
      spots: [spot('Whitby', 54.5, -0.6, { gated: true, rating: null, warnIn: true })],
      warnCovered: new Set(['Whitby']),
    });
    const chip = chipNamed('Whitby');
    expect(chip).toHaveAttribute('data-warn', 'in');
    expect(chip).toHaveAttribute('data-gated', 'true');
    expect(chip.getAttribute('aria-label')).not.toContain('not in this warning');
  });

  it('marks an Ask pick chip, and names a faded one', async () => {
    const pick = {
      rank: 1, shortWindow: 'Sat AM', rating: 4, verdict: 'WORTH_IT', label: 'Pick 1: Whitby', selected: false,
    };
    await mount({ spots: [spot('Whitby', 54.5, -0.6, { askPick: pick })], warnCovered: new Set(['Bamburgh']) });
    const chip = document.querySelector('.wf-maplab-pick');
    expect(chip).toHaveAttribute('data-warn', 'out');
    expect(chip).toHaveAttribute('aria-label', 'Pick 1: Whitby, not in this warning');
  });

  it('marks a stood place; one inside the warning is named as it always was', async () => {
    await mount({
      stoodPlaces: [stoodPlace('Tynemouth'), stoodPlace('Seaham', { key: '@Seaham', lat: 54.8 })],
      warnCovered: new Set(['Tynemouth']),
    });
    const inside = chipNamed('Tynemouth');
    expect(inside).toHaveAttribute('data-warn', 'in');
    expect(inside.getAttribute('aria-label')).not.toContain('not in this warning');
    const outside = chipNamed('Seaham');
    expect(outside).toHaveAttribute('data-warn', 'out');
    expect(outside.getAttribute('aria-label')).toMatch(/, not in this warning$/);
  });

  it('marks a big-seas chip and names a faded one', async () => {
    await mount({ bigSeasChips: [SEAS], warnCovered: new Set(['Whitby']) });
    const chip = document.querySelector('.wf-bsc');
    expect(chip).toHaveAttribute('data-warn', 'out');
    expect(chip.getAttribute('aria-label')).toMatch(/, not in this warning$/);
  });

  it('a big-seas chip inside the warning reads as it always did', async () => {
    await mount({ bigSeasChips: [SEAS], warnCovered: new Set(['Bamburgh']) });
    const chip = document.querySelector('.wf-bsc');
    expect(chip).toHaveAttribute('data-warn', 'in');
    expect(chip.getAttribute('aria-label')).not.toContain('not in this warning');
  });
});
