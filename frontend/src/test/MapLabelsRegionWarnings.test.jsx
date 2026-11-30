import React from 'react';
import {
  describe, it, expect, vi,
} from 'vitest';
import { act } from '@testing-library/react';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());

vi.mock('react-leaflet', async () => (await import('./mapLabelsKit.js')).reactLeafletMock());

import MapLabels from '../components/map/MapLabels.jsx';
import {
  renderLabels, setupLabelHarness, withMeasuredLabels,
} from './mapLabelsKit.js';
import { levelClasses } from '../utils/warnings.js';
import { regionWarningLines } from '../utils/warningLens.js';
import { warning } from './warningsFixture.js';

/**
 * The region labels' warning lines (weather-warnings-plan.md section 17, WG1; review amendments 17.4): a covered
 * region's label gets one line per warning (a text chip and "N of M places"), in all three body variants, visual only,
 * the level colour on the chip and nowhere else, and gone with the window.
 */

const spot = (name, lat, lng, over = {}) => ({
  name, lat, lng, rid: 'North East', rating: 3, bortleClass: null, driveMinutes: null, ...over,
});
const SPOTS = [
  spot('Bamburgh', 55.6, -1.7, { rating: 4 }),
  spot('Whitby', 54.5, -0.6),
  spot('Buttermere', 54.9, -2.4, { rid: 'The Lakes', rating: 2 }),
];

const YELLOW_RAIN = warning({
  warningId: 'rain',
  level: 'YELLOW',
  weatherTypes: ['RAIN'],
  regions: [
    {
      id: 1, name: 'North East', placeCount: 9, totalPlaces: 31,
    },
    {
      id: 2, name: 'The Lakes', placeCount: 1, totalPlaces: 4,
    },
  ],
});
const AMBER_WIND = warning({
  warningId: 'wind',
  level: 'AMBER',
  weatherTypes: ['WIND', 'RAIN'],
  regions: [{
    id: 1, name: 'North East', placeCount: 3, totalPlaces: 31,
  }],
});
const linesFor = (...warnings) => regionWarningLines(warnings);

const h = setupLabelHarness({ zoom: 9 });

const mount = (props = {}) => renderLabels(h, <MapLabels spots={SPOTS} {...props} />);
const regions = () => [...document.querySelectorAll('[data-testid="map-label-region"]')];
const regionNamed = (name) => regions().find((r) => r.textContent.startsWith(name));
const warnLines = (label) => [...label.querySelectorAll('[data-testid="map-label-region-warn"]')];

describe('a region label that carries a warning (WG1)', () => {
  it('prints a line under the name: the chip (level word and every type) and "9 of 31 places" in quiet mono', async () => {
    await mount({ warnRegions: linesFor(YELLOW_RAIN) });
    const label = regionNamed('North East');
    expect(label).toHaveAttribute('data-warn', 'true');
    const [line] = warnLines(label);
    expect(line.querySelector('[data-testid="map-label-region-chip"]')).toHaveTextContent('Yellow rain');
    expect(line.querySelector('[data-testid="map-label-region-count"]')).toHaveTextContent('9 of 31 places');
    // The name is its own span and the warning lines come after it.
    const kids = [...label.children].map((c) => c.className);
    expect(kids).toEqual(['wf-maplab-region-name', 'wf-maplab-region-warns']);
    expect(label.querySelector('.wf-maplab-region-name')).toHaveTextContent('North East');
  });

  it('names every type on one chip, never folding them into "+N"', async () => {
    await mount({ warnRegions: linesFor(AMBER_WIND) });
    const chip = regionNamed('North East').querySelector('[data-testid="map-label-region-chip"]');
    expect(chip).toHaveTextContent('Amber wind, rain');
    expect(chip.textContent).not.toMatch(/\+\d/);
  });

  it('shows nothing new on a region without covered places', async () => {
    await mount({ warnRegions: new Map([['North East', linesFor(YELLOW_RAIN).get('North East')]]) });
    const bare = regionNamed('The Lakes');
    expect(bare).not.toHaveAttribute('data-warn');
    expect(bare.querySelector('[data-testid="map-label-region-warns"]')).toBeNull();
    expect(bare.textContent).toBe('The Lakes');
    expect(regionNamed('North East')).toHaveAttribute('data-warn', 'true');
  });

  it('appears and goes with the window: no lines at all once the prop is withdrawn', async () => {
    const view = await mount({ warnRegions: linesFor(YELLOW_RAIN) });
    expect(warnLines(regionNamed('North East'))).toHaveLength(1);
    await act(async () => { view.rerender(<MapLabels spots={SPOTS} warnRegions={null} />); });
    await h.frames.run();
    expect(document.querySelector('[data-testid="map-label-region-warns"]')).toBeNull();
    expect(regions().length).toBeGreaterThan(0);
    regions().forEach((r) => expect(r).not.toHaveAttribute('data-warn'));
    expect(regions().map((r) => r.textContent).sort()).toEqual(['North East', 'The Lakes']);
  });

  it('with two warnings: one line each, most severe first, each with its short count', async () => {
    await mount({ warnRegions: linesFor(YELLOW_RAIN, AMBER_WIND) });
    const lines = warnLines(regionNamed('North East'));
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toBe('Amber wind, rain3 of 31');
    expect(lines[1].textContent).toBe('Yellow rain9 of 31');
    expect(lines[0].querySelector('[data-testid="map-label-region-chip"]')).toHaveAttribute('data-level', 'AMBER');
    expect(lines[1].querySelector('[data-testid="map-label-region-chip"]')).toHaveAttribute('data-level', 'YELLOW');
  });

  it('a region with only one of the two warnings keeps the long count', async () => {
    await mount({ warnRegions: linesFor(YELLOW_RAIN, AMBER_WIND) });
    const lakes = regionNamed('The Lakes');
    expect(warnLines(lakes)).toHaveLength(1);
    expect(lakes.querySelector('[data-testid="map-label-region-count"]')).toHaveTextContent('1 of 4 places');
  });

  it('says "N places" when the served payload has no total (an older payload)', async () => {
    const lines = regionWarningLines([warning({
      warningId: 'old', level: 'YELLOW', weatherTypes: ['RAIN'], regions: [{ id: 1, name: 'North East', placeCount: 9 }],
    })]);
    await mount({ warnRegions: lines });
    expect(regionNamed('North East').querySelector('[data-testid="map-label-region-count"]')).toHaveTextContent(/^9 places$/);
  });

  it('puts the warning line after the existing lines in all three body variants', async () => {
    // Plain: covered above. Stood down: after "stood down · cause".
    await mount({
      warnRegions: linesFor(YELLOW_RAIN),
      standRegions: [{
        rid: 'North East',
        cause: 'rain',
        points: [{ lat: 55.0, lng: -1.5, rid: 'North East' }, { lat: 55.2, lng: -1.7, rid: 'North East' }],
      }],
    });
    const stood = regions().find((r) => r.dataset.standdown);
    expect([...stood.children].map((c) => c.className)).toEqual([
      'wf-maplab-standdown-name', 'wf-maplab-standdown-cause', 'wf-maplab-region-warns',
    ]);
    expect(stood.querySelector('.wf-maplab-standdown-cause')).toHaveTextContent('stood down · rain');
    expect(stood).toHaveAttribute('data-warn', 'true');
  });

  it('puts the warning line after the picks line on a body shaped by the reader\'s picks', async () => {
    await mount({
      warnRegions: linesFor(YELLOW_RAIN),
      regionPicks: new Map([['North East', 2], ['The Lakes', 0]]),
    });
    const label = regionNamed('North East');
    expect([...label.children].map((c) => c.className)).toEqual([
      'wf-maplab-region-name', 'wf-maplab-region-picks', 'wf-maplab-region-warns',
    ]);
    expect(label).toHaveAttribute('data-picks', 'true');
    expect(label).toHaveAttribute('data-warn', 'true');
  });

  it('stays visual only: aria-hidden, click-through, no button or link, and no spoken warning sentence', async () => {
    await mount({ warnRegions: linesFor(YELLOW_RAIN) });
    expect(regions().length).toBeGreaterThan(0);
    regions().forEach((label) => {
      expect(label).toHaveAttribute('aria-hidden', 'true');
      expect(label.querySelector('button, a, [role], [tabindex]')).toBeNull();
      expect(label).not.toHaveAttribute('aria-label');
    });
    expect(document.body.textContent).not.toMatch(/covers 9 of its 31/);
  });

  it('puts the level colour on the chip and nowhere else in the label', async () => {
    await mount({ warnRegions: linesFor(YELLOW_RAIN, AMBER_WIND) });
    const colours = ['YELLOW', 'AMBER', 'RED'].flatMap((level) => levelClasses(level).split(' '));
    const label = regionNamed('North East');
    const offenders = [label, ...label.querySelectorAll('*')].filter((el) => (
      colours.some((c) => el.classList.contains(c)) && el.closest('[data-testid="map-label-region-chip"]') == null
    ));
    expect(offenders).toHaveLength(0);
    const chips = label.querySelectorAll('[data-testid="map-label-region-chip"]');
    expect(chips).toHaveLength(2);
    expect(chips[0].className).toContain(levelClasses('AMBER'));
    expect(chips[1].className).toContain(levelClasses('YELLOW'));
  });

  const RED_WIND = warning({
    warningId: 'red', level: 'RED', weatherTypes: ['WIND'], regions: [{
      id: 1, name: 'North East', placeCount: 1, totalPlaces: 2,
    }],
  });
  it.each([
    ['no warning', null, 'true'],
    ['a Yellow warning', linesFor(YELLOW_RAIN), 'true'],
    ['an Amber warning', linesFor(AMBER_WIND), undefined],
    ['a Red warning', linesFor(RED_WIND), undefined],
  ])('the hottest-region ink under %s', async (_name, warnRegions, expected) => {
    await mount({ warnRegions });
    expect(regionNamed('North East').dataset.hot).toBe(expected);
  });

  it('a covered region whose label cannot be placed is simply not drawn (the Where row, not the label, is the carrier)', async () => {
    h.restoreMeasure();
    // A label wider than the frame cannot fit anywhere: the greedy pass drops it, as it always could.
    h.restoreMeasure = withMeasuredLabels(5000, 14);
    await mount({ warnRegions: linesFor(YELLOW_RAIN) });
    expect(regions().length).toBeGreaterThan(0);
    regions().forEach((r) => expect(r.style.display).toBe('none'));
  });

  it('still places a covered place chip beside a tall (3 to 4 line) region label', async () => {
    h.restoreMeasure();
    h.restoreMeasure = withMeasuredLabels(60, 14, 64);
    const spread = [
      spot('West Chip', 55.0, -2.6, { warnIn: true }),
      spot('East Chip', 55.0, 1.4, { warnIn: true }),
    ];
    await mount({ spots: spread, warnRegions: linesFor(AMBER_WIND, YELLOW_RAIN), warnCovered: new Set(['West Chip', 'East Chip']) });
    const chips = [...document.querySelectorAll('[data-testid="map-label-chip"]')];
    expect(chips).toHaveLength(2);
    expect(chips.length).toBeGreaterThan(0);
    chips.forEach((chip) => expect(chip.style.display).not.toBe('none'));
    expect(regionNamed('North East').style.display).not.toBe('none');
  });
});
