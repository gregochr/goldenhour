import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent } from '@testing-library/react';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());
vi.mock('react-leaflet', async () => (await import('./mapLabelsKit.js')).reactLeafletMock());

import MapLabels from './mapLabelsHost.jsx';
import { bigSeasChipItems } from '../utils/mapLabels.js';
import { SATURDAY } from './bigSeasFixtures.js';
import { renderLabels, setupLabelHarness, withMeasuredLabels } from './mapLabelsKit.js';

/**
 * Hot-topic symbols in the label layer (map-topics-back-plan.md T2): badges INSIDE a placed label (location chip, Ask
 * pick chip, big-seas chip), and badges ALONE for a marked place the placer gave no label (a chip that lost the
 * collision, a compact pick). jsdom loads no stylesheet, so what the CSS hides ({@code .wf-topic-badges} on a compact
 * pick) is asserted through the attributes the CSS keys on. The map projects 100 px per degree into an 800 x 500 frame.
 */

const h = setupLabelHarness({ zoom: 12 });

const MIST = { type: 'MIST', name: 'Mist', where: null };
const SNOW = { type: 'SNOW_FRESH', name: 'Fresh snow', where: '12 places' };
const SEAS = { type: 'BIG_SEAS', name: 'Big seas', where: '1 structure' };

const spot = (name, lat, lng, over = {}) => ({
  name, lat, lng, rid: 'North East', rating: 4, ...over,
});
const pick = (over = {}) => ({
  rank: 1, shortWindow: 'Sat AM', rating: 4, verdict: 'WORTH_IT', label: 'Pick 1', selected: false, ...over,
});

const layer = () => document.querySelector('[data-testid="map-labels"]');
const chipNamed = (name) => [...document.querySelectorAll('[data-testid="map-label-chip"]')]
  .find((el) => el.textContent.includes(name));
const aloneFor = (name) => document.querySelector(`[data-testid="map-topic-alone"][data-place="${name}"]`);
const topicsOf = (el) => [...el.querySelectorAll('.wf-topic-badge')].map((b) => b.dataset.topic);

/** Every label 60 px wide and 200 tall: two at one point cannot both be placed, and nothing can be nudged clear. */
function crowded() {
  h.restoreMeasure();
  h.restoreMeasure = withMeasuredLabels(60, 200);
}

describe('MapLabels: badges inside a placed label', () => {
  it('leads a marked chip with its badges in selection order, aria-hidden, and names the topics in its label', async () => {
    await renderLabels(h, <MapLabels spots={[
      spot('Castlerigg', 54.6, -3.0, { rating: 3, topicMarks: [SNOW, MIST] }),
      spot('Plain', 55.0, -1.0, { rating: 5 }),
    ]}
    />);
    const chip = chipNamed('Castlerigg');
    const badges = chip.querySelector('.wf-topic-badges');
    expect(badges).toHaveAttribute('aria-hidden', 'true');
    expect(badges).toBe(chip.firstElementChild);
    expect(topicsOf(chip)).toEqual(['SNOW_FRESH', 'MIST']);
    expect([...badges.querySelectorAll('.wf-topic-badge')].every((b) => b.dataset.size === 'chip')).toBe(true);
    expect(chip).toHaveAttribute('aria-label', 'Castlerigg, 3 star, Fresh snow, Mist');
    expect(chip).toHaveAttribute('data-topic-mark', 'true');
    expect(chipNamed('Plain').querySelector('.wf-topic-badges')).toBeNull();
    expect(aloneFor('Castlerigg')).toBeNull();
  });

  it('puts the topics before the not-in-this-warning suffix, never after it', async () => {
    await renderLabels(h, <MapLabels
      spots={[spot('Castlerigg', 54.6, -3.0, { rating: 3, topicMarks: [MIST] })]}
      warnCovered={new Set(['Elsewhere'])}
    />);
    expect(chipNamed('Castlerigg').getAttribute('aria-label')).toMatch(/^Castlerigg, 3 star, Mist, /);
  });

  it('gives an Ask pick chip the badges but keeps the card\'s own name', async () => {
    await renderLabels(h, <MapLabels spots={[
      spot('Whitby', 54.5, -0.6, { askPick: pick(), topicMarks: [MIST] }),
    ]}
    />);
    const chip = document.querySelector('[data-ask="pick"]');
    expect(chip).toHaveAttribute('aria-label', 'Pick 1');
    expect(chip.querySelector('.wf-topic-badges')).toHaveAttribute('aria-hidden', 'true');
    expect(topicsOf(chip)).toEqual(['MIST']);
    expect(aloneFor('Whitby')).toBeNull();
  });

  it('shows the big-seas chip\'s own bolt as its Big seas mark, with the other topics\' badges before it', async () => {
    const roster = new Map([[243, { name: 'Roker Pier', lat: 54.92, lon: -1.36, regionName: 'North East' }]]);
    const row = { kind: 'solar', eventType: 'SUNSET', date: SATURDAY.date };
    const items = bigSeasChipItems(SATURDAY, roster, 9, row).slice(0, 1);
    await renderLabels(h, <MapLabels
      spots={[spot('Roker Pier', 54.92, -1.36, { topicMarks: [SEAS, MIST] })]}
      bigSeasChips={items}
    />);
    const chip = document.querySelector('[data-kind="big-seas"]');
    expect(topicsOf(chip)).toEqual(['MIST']);
    expect(chip.querySelectorAll('[data-testid="wf-bolt"]')).toHaveLength(1);
    expect(aloneFor('Roker Pier')).toBeNull();
  });

  it('draws no badge on a big-seas chip whose place is marked by Big seas alone', async () => {
    const roster = new Map([[243, { name: 'Roker Pier', lat: 54.92, lon: -1.36, regionName: 'North East' }]]);
    const row = { kind: 'solar', eventType: 'SUNSET', date: SATURDAY.date };
    const items = bigSeasChipItems(SATURDAY, roster, 9, row).slice(0, 1);
    await renderLabels(h, <MapLabels
      spots={[spot('Roker Pier', 54.92, -1.36, { topicMarks: [SEAS] })]}
      bigSeasChips={items}
    />);
    const chip = document.querySelector('[data-kind="big-seas"]');
    expect(chip.querySelector('.wf-topic-badges')).toBeNull();
    expect(chip.querySelectorAll('[data-testid="wf-bolt"]')).toHaveLength(1);
    expect(aloneFor('Roker Pier')).toBeNull();
  });
});

describe('MapLabels: badges alone', () => {
  it('shows a marked place whose chip lost the collision as a button, named and titled, and never drops it', async () => {
    crowded();
    await renderLabels(h, <MapLabels spots={[
      spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
      spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [SNOW, MIST] }),
    ]}
    />);
    // One chip fits at the shared point; the other keeps its symbols, alone.
    const placedChips = [...document.querySelectorAll('[data-testid="map-label-chip"]')]
      .filter((el) => el.style.display !== 'none');
    expect(placedChips).toHaveLength(1);
    const lostName = placedChips[0].textContent.includes('First') ? 'Second' : 'First';
    const alone = aloneFor(lostName);
    expect(alone.tagName).toBe('BUTTON');
    expect(alone).toHaveAttribute('type', 'button');
    expect(alone).toHaveClass('wf-topic-alone');
    expect(alone).not.toHaveClass('wf-maplab-chip');
    const marks = lostName === 'Second' ? [SNOW, MIST] : [MIST];
    expect(alone).toHaveAttribute('aria-label', `${lostName}, ${marks.map((m) => m.name).join(', ')}`);
    expect(alone).toHaveAttribute('title', `${lostName}, ${marks.map((m) => m.name).join(', ')}`);
    expect(topicsOf(alone)).toEqual(marks.map((m) => m.type));
    expect([...alone.querySelectorAll('.wf-topic-badge')].every((b) => b.dataset.size === 'alone')).toBe(true);
    // Drawn (forced, committed), not parked or hidden.
    expect(alone.style.left).not.toBe('-9999px');
    expect(alone.style.display).not.toBe('none');
    expect(alone.style.left).toMatch(/px$/);
  });

  it('renders the badges alone BEFORE every chip, so a chip wins the pointer where they overlap', async () => {
    crowded();
    await renderLabels(h, <MapLabels spots={[
      spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
      spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
    ]}
    />);
    const kids = [...layer().children];
    const firstChip = kids.findIndex((el) => el.dataset.testid === 'map-label-chip');
    const lastAlone = kids.map((el) => el.dataset.testid).lastIndexOf('map-topic-alone');
    expect(lastAlone).toBeGreaterThanOrEqual(0);
    expect(lastAlone).toBeLessThan(firstChip);
  });

  it('gives a compact Ask pick its badges alone: the rank circle hides the inner ones', async () => {
    crowded();
    await renderLabels(h, <MapLabels spots={[
      spot('Alpha', 55.0, -1.0, { askPick: pick({ rank: 1, label: 'Pick 1' }), topicMarks: [MIST] }),
      spot('Beta', 55.0, -1.0, { askPick: pick({ rank: 2, label: 'Pick 2' }), topicMarks: [SNOW] }),
    ]}
    />);
    const compact = document.querySelector('[data-ask="pick"][data-compact="true"]');
    expect(compact).not.toBeNull();
    const name = compact.getAttribute('aria-label') === 'Pick 1' ? 'Alpha' : 'Beta';
    expect(aloneFor(name)).not.toBeNull();
    // The one with a full chip has no badges alone.
    expect(aloneFor(name === 'Alpha' ? 'Beta' : 'Alpha')).toBeNull();
  });

  it('carries the chips\' selection, Ask fade and in-warning attributes', async () => {
    crowded();
    await renderLabels(h, <MapLabels
      spots={[
        spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
        spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
        spot('Pickd', 54.0, -2.0, { askPick: pick(), topicMarks: [MIST] }),
      ]}
      selectedName="First"
      warnCovered={new Set(['Second'])}
    />);
    const alone = aloneFor('Second');
    expect(alone).toHaveAttribute('data-ask', 'fade');
    expect(alone).not.toHaveAttribute('data-selected');
    expect(alone).toHaveAttribute('data-warn', 'in');
    expect(alone.getAttribute('aria-label')).toBe('Second, Mist');
  });

  it('says a faded-out-of-warning place is not in the warning, and carries no selection', async () => {
    crowded();
    await renderLabels(h, <MapLabels
      spots={[
        spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
        spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
      ]}
      warnCovered={new Set(['First'])}
    />);
    const alone = aloneFor('Second');
    expect(alone).toHaveAttribute('data-warn', 'out');
    expect(alone).not.toHaveAttribute('data-selected');
    expect(alone).not.toHaveAttribute('data-ask');
    expect(alone.getAttribute('aria-label')).toBe('Second, Mist, not in this warning');
  });

  it('never fades a pick drawn alone while an answer\'s picks are on the map', async () => {
    crowded();
    await renderLabels(h, <MapLabels spots={[
      spot('Alpha', 55.0, -1.0, { askPick: pick({ rank: 1 }), topicMarks: [MIST] }),
      spot('Beta', 55.0, -1.0, { askPick: pick({ rank: 2, label: 'Pick 2' }), topicMarks: [MIST] }),
    ]}
    />);
    const alonePick = ['Alpha', 'Beta'].map(aloneFor).find(Boolean);
    expect(alonePick).not.toHaveAttribute('data-ask');
  });

  it('presses exactly as the chip does: it selects the place, or chooses a pick\'s card', async () => {
    crowded();
    const onSelect = vi.fn();
    const onSelectAskPick = vi.fn();
    await renderLabels(h, <MapLabels
      spots={[
        spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
        spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
        spot('Alpha', 54.0, -2.0, { askPick: pick({ rank: 1 }), topicMarks: [MIST] }),
        spot('Beta', 54.0, -2.0, { askPick: pick({ rank: 2, label: 'Pick 2' }), topicMarks: [MIST] }),
      ]}
      onSelect={onSelect}
      onSelectAskPick={onSelectAskPick}
    />);
    const plain = document.querySelector('[data-testid="map-topic-alone"][data-place="First"], [data-testid="map-topic-alone"][data-place="Second"]');
    await act(async () => { fireEvent.click(plain); });
    expect(onSelect).toHaveBeenCalledWith(plain.dataset.place);
    expect(document.activeElement).toBe(plain);

    const alonePick = ['Alpha', 'Beta'].map(aloneFor).find(Boolean);
    expect(alonePick).toBeTruthy();
    await act(async () => { fireEvent.click(alonePick); });
    expect(onSelectAskPick).toHaveBeenCalledWith(alonePick.dataset.place === 'Alpha' ? 1 : 2);
  });

  it('falls back to selecting the place when a pick has no pick handler', async () => {
    crowded();
    const onSelect = vi.fn();
    await renderLabels(h, <MapLabels
      spots={[
        spot('Alpha', 54.0, -2.0, { askPick: pick({ rank: 1 }), topicMarks: [MIST] }),
        spot('Beta', 54.0, -2.0, { askPick: pick({ rank: 2, label: 'Pick 2' }), topicMarks: [MIST] }),
      ]}
      onSelect={onSelect}
    />);
    const alonePick = ['Alpha', 'Beta'].map(aloneFor).find(Boolean);
    await act(async () => { fireEvent.click(alonePick); });
    expect(onSelect).toHaveBeenCalledWith(alonePick.dataset.place);
  });

  it('draws nothing alone for an unmarked place or a marked place that has its chip', async () => {
    await renderLabels(h, <MapLabels spots={[
      spot('Plain', 55.0, -1.0, { rating: 5 }),
      spot('Marked', 54.0, -2.0, { rating: 4, topicMarks: [MIST] }),
    ]}
    />);
    expect(document.querySelector('[data-testid="map-topic-alone"]')).toBeNull();
  });
});
