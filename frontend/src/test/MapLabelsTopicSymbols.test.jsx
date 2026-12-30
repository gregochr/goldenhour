import { refuseHiddenFocus } from './refuseHiddenFocus.js';
import React, { useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent } from '@testing-library/react';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());
vi.mock('react-leaflet', async () => (await import('./mapLabelsKit.js')).reactLeafletMock());

import MapLabels from './mapLabelsHost.jsx';
import { bigSeasChipItems } from '../utils/mapLabels.js';
import { SATURDAY } from './bigSeasFixtures.js';
import {
  makeMap, mapHolder, renderLabels, setupLabelHarness, withMeasuredLabels,
} from './mapLabelsKit.js';

/**
 * Hot-topic symbols in the label layer (map-topics-back-plan.md T2): badges INSIDE a placed label (location chip, Ask
 * pick chip, big-seas chip), and badges ALONE for a marked place the placer gave no label (a chip that lost the
 * collision, a compact pick). jsdom loads no stylesheet, so what the CSS hides ({@code .wf-topic-badges} on a compact
 * pick) is asserted through the attributes the CSS keys on. The map projects 100 px per degree into an 800 x 500 frame.
 */

const h = setupLabelHarness({ zoom: 12 });

const MIST = { type: 'MIST', name: 'Mist', detail: null };
const SNOW = { type: 'SNOW_FRESH', name: 'Fresh snow', detail: 'HW 15:42 · 4.4 m' };
const SEAS = { type: 'BIG_SEAS', name: 'Big seas', detail: null };

const spot = (name, lat, lng, over = {}) => ({
  name, lat, lng, rid: 'North East', rating: 4, ...over,
});
const pick = (over = {}) => ({
  rank: 1, shortWindow: 'Sat AM', rating: 4, verdict: 'WORTH_IT', label: 'Pick 1', selected: false, ...over,
});

const layer = () => document.querySelector('[data-testid="map-labels"]');
const chipNamed = (name) => [...document.querySelectorAll('[data-testid="map-label-chip"]')]
  .find((el) => el.textContent.includes(name));
/** The badges alone the reader can see: the layer keeps one mounted (hidden) for every marked place. */
const shownAlone = () => [...document.querySelectorAll('[data-testid="map-topic-alone"]')]
  .filter((el) => el.style.display !== 'none' && el.style.visibility !== 'hidden');
const aloneFor = (name) => shownAlone().find((el) => el.dataset.place === name) ?? null;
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
    // The rating's mark leads, then the badges.
    expect(badges).toBe(chip.firstElementChild.nextElementSibling);
    expect(chip.firstElementChild).toHaveClass('wf-maplab-chip-m');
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
    expect(chip.querySelectorAll('.wf-bsc-bolt[data-icon="BIG_SEAS"]')).toHaveLength(1);
    expect(chip.querySelectorAll('[data-icon="BIG_SEAS"]')).toHaveLength(1);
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
    expect(chip.querySelectorAll('.wf-bsc-bolt[data-icon="BIG_SEAS"]')).toHaveLength(1);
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
    const plain = ['First', 'Second'].map(aloneFor).find(Boolean);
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
    expect(shownAlone()).toEqual([]);
  });
});

describe('MapLabels: badges alone keep focus through the selection they cause', () => {
  /** Holds the selection as the host does, so a press really re-renders the layer with a new frame. */
  function Selecting({ spots }) {
    const [selected, setSelected] = useState(null);
    return <MapLabels spots={spots} selectedName={selected} onSelect={setSelected} />;
  }

  it('moves focus from a pressed badge to the place\'s chip once the selection gives it one, never to <body>', async () => {
    crowded();
    await renderLabels(h, <Selecting spots={[
      spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
      spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
    ]}
    />);
    const first = aloneFor('Second');
    expect(first).not.toBeNull();
    await act(async () => { fireEvent.click(first); });
    await act(async () => { await h.frames.run(); });
    const active = document.activeElement;
    expect(active).not.toBe(document.body);
    expect(active.isConnected).toBe(true);
    expect(active.style.display).not.toBe('none');
    // The selection offers its chip first, so the pressed place now has one and First has the badges alone.
    expect(active).toBe(chipNamed('Second'));
    expect(active).toHaveAttribute('data-selected', 'true');
    expect(aloneFor('First')).not.toBeNull();
  });

  it('hands focus to the place\'s big-seas chip when the selection places it', async () => {
    crowded();
    const roster = new Map([[243, { name: 'Roker Pier', lat: 54.92, lon: -1.36, regionName: 'North East' }]]);
    const row = { kind: 'solar', eventType: 'SUNSET', date: SATURDAY.date };
    const [one] = bigSeasChipItems(SATURDAY, roster, 9, row);
    const two = { ...one, key: `${one.key}-b`, locationId: 9999, name: 'Whitburn Pier' };
    function Host() {
      const [selected, setSelected] = useState(null);
      return (
        <MapLabels
          spots={[
            spot('Roker Pier', 54.92, -1.36, { topicMarks: [SEAS, MIST] }),
            spot('Whitburn Pier', 54.92, -1.36, { topicMarks: [SEAS, MIST] }),
          ]}
          bigSeasChips={[one, two]}
          selectedName={selected}
          onSelect={setSelected}
        />
      );
    }
    await renderLabels(h, <Host />);
    const lost = aloneFor('Whitburn Pier');
    expect(lost).not.toBeNull();
    await act(async () => { fireEvent.click(lost); });
    await act(async () => { await h.frames.run(); });
    expect(document.activeElement.dataset.kind).toBe('big-seas');
    expect(document.activeElement).toHaveAttribute('data-selected', 'true');
  });

  it('hands a badge reached without a press on to its place\'s chip', async () => {
    crowded();
    const spots = [
      spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
      spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
    ];
    const { rerender } = await renderLabels(h, <MapLabels spots={spots} />);
    aloneFor('Second').focus();

    await act(async () => { rerender(<MapLabels spots={spots} selectedName="Second" />); });
    await act(async () => { await h.frames.run(); });

    expect(aloneFor('Second')).toBeNull();
    expect(document.activeElement).toBe(chipNamed('Second'));
  });

  it('hands a chip that loses its room on to the badges of the same place', async () => {
    crowded();
    const spots = [
      spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
      spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
    ];
    const { rerender } = await renderLabels(h, <MapLabels spots={spots} />);
    chipNamed('First').focus();

    await act(async () => { rerender(<MapLabels spots={spots} selectedName="Second" />); });
    await act(async () => { await h.frames.run(); });

    expect(document.activeElement).toBe(aloneFor('First'));
  });

  it('hands a big-seas chip that loses its room on to the badges of the same place', async () => {
    crowded();
    const roster = new Map([[243, { name: 'Roker Pier', lat: 54.92, lon: -1.36, regionName: 'North East' }]]);
    const row = { kind: 'solar', eventType: 'SUNSET', date: SATURDAY.date };
    const [one] = bigSeasChipItems(SATURDAY, roster, 9, row);
    const two = { ...one, key: `${one.key}-b`, locationId: 9999, name: 'Whitburn Pier' };
    const spots = [
      spot('Roker Pier', 54.92, -1.36, { topicMarks: [SEAS, MIST] }),
      spot('Whitburn Pier', 54.92, -1.36, { topicMarks: [SEAS, MIST] }),
    ];
    const labels = (selected) => <MapLabels spots={spots} bigSeasChips={[one, two]} selectedName={selected} />;
    const { rerender } = await renderLabels(h, labels(null));
    const seas = [...document.querySelectorAll('[data-kind="big-seas"]')]
      .find((el) => el.style.display !== 'none');
    expect(seas.textContent).toContain('Roker Pier');
    seas.focus();

    await act(async () => { rerender(labels('Whitburn Pier')); });
    await act(async () => { await h.frames.run(); });

    expect(seas.style.display).toBe('none');
    expect(document.activeElement).toBe(aloneFor('Roker Pier'));
  });

  it('gives up when the new frame arrives more than a second after the press', async () => {
    crowded();
    let clock = 1000;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    function Slow() {
      const [selected, setSelected] = useState(null);
      return (
        <MapLabels
          spots={[
            spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
            spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
          ]}
          selectedName={selected}
          // The press stamped 1000; the selection (and so the new frame) lands 4 s later.
          onSelect={(name) => { clock = 5000; setSelected(name); }}
        />
      );
    }
    await renderLabels(h, <Slow />);
    await act(async () => { fireEvent.click(aloneFor('Second')); });
    await act(async () => { await h.frames.run(); });
    expect(document.activeElement).not.toBe(chipNamed('Second'));
    now.mockRestore();
  });

  it('keeps a pressed badge focused when the place stays on badges alone', async () => {
    h.restoreMeasure();
    h.restoreMeasure = withMeasuredLabels(60, 200);
    const alone = (props) => (
      <MapLabels spots={[]} markOnlySpots={[spot('Pier', 55.0, -1.0, { topicMarks: [SEAS] })]} {...props} />
    );
    function Host() {
      const [selected, setSelected] = useState(null);
      return alone({ selectedName: selected, onSelect: setSelected });
    }
    await renderLabels(h, <Host />);
    const button = aloneFor('Pier');
    await act(async () => { fireEvent.click(button); });
    await act(async () => { await h.frames.run(); });
    expect(document.activeElement).toBe(aloneFor('Pier'));
    expect(document.activeElement).toHaveAttribute('data-selected', 'true');
  });

  it('leaves focus alone when the reader moved it elsewhere before the selection rendered', async () => {
    crowded();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    await renderLabels(h, <Selecting spots={[
      spot('First', 55.0, -1.0, { rating: 5, topicMarks: [MIST] }),
      spot('Second', 55.0, -1.0, { rating: 4, topicMarks: [MIST] }),
    ]}
    />);
    const press = aloneFor('Second');
    await act(async () => { fireEvent.click(press); outside.focus(); });
    await act(async () => { await h.frames.run(); });
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});

describe('MapLabels: a marked place no label spot names (a Big seas structure that was stood down or under the floor)', () => {
  it('gets badges alone from its own coordinates, and never a chip', async () => {
    await renderLabels(h, <MapLabels
      spots={[spot('Other', 54.0, -2.0, { rating: 5 })]}
      markOnlySpots={[spot('Pier', 55.0, -1.0, { topicMarks: [SEAS] })]}
    />);
    const alone = aloneFor('Pier');
    expect(alone).not.toBeNull();
    expect(topicsOf(alone)).toEqual(['BIG_SEAS']);
    expect(chipNamed('Pier')).toBeUndefined();
    expect(alone.getAttribute('aria-label')).toBe('Pier, Big seas');
  });

  it('is drawn at the zoom where big-seas chips are not (13 and up), and is the selected mark when selected', async () => {
    mapHolder.current = makeMap({ zoom: 13 });
    await renderLabels(h, <MapLabels
      spots={[]}
      markOnlySpots={[spot('Pier', 55.0, -1.0, { topicMarks: [SEAS] })]}
      selectedName="Pier"
    />);
    const alone = aloneFor('Pier');
    expect(alone).toHaveAttribute('data-selected', 'true');
    // The same selector `MapView`'s selectionFocusTarget reads finds it.
    expect(document.querySelector('[data-testid="map-topic-alone"][data-selected="true"]')).toBe(alone);
  });

  it('draws no badges alone for a mark-only place outside the viewport', async () => {
    await renderLabels(h, <MapLabels
      spots={[]}
      markOnlySpots={[spot('Far', 70.0, 20.0, { topicMarks: [SEAS] })]}
    />);
    expect(aloneFor('Far')).toBeNull();
  });
});


describe('MapLabels: focused badges alone that the pool moves', () => {
  let restoreFocus;
  beforeEach(() => { restoreFocus = refuseHiddenFocus(); });
  afterEach(() => { restoreFocus(); });

  it('keeps focus when the pool order changes', async () => {
    crowded();
    const winners = [spot('West winner', 55.0, -2.0, { rating: 5 }), spot('East winner', 55.0, 0.0, { rating: 5 })];
    const west = spot('West', 55.0, -2.0, { rating: 3, topicMarks: [MIST] });
    const east = spot('East', 55.0, 0.0, { rating: 3, topicMarks: [MIST] });
    const { rerender } = await renderLabels(h, <MapLabels spots={[...winners, west, east]} />);
    const badges = aloneFor('West');
    act(() => { badges.focus(); });

    await act(async () => { rerender(<MapLabels spots={[...winners, east, west]} />); });

    expect(badges.previousElementSibling).toHaveAttribute('data-place', 'East');
    expect(document.activeElement).toBe(badges);
  });
});
