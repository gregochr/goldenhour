/**
 * The map's chips grouped by served family (owner, 2026-12-31): one Snow chip, one Mist chip, as This week's lanes
 * already group them. Fixtures are shaped like the served payload: `family` and `familyLabel` come from the server.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import MapPlaceTopics from '../components/map/MapPlaceTopics.jsx';
import PlaceTopics from '../components/map/place/PlaceTopics.jsx';
import MapTopicSymbols from '../components/map/MapTopicSymbols.jsx';
import { marksOf, topicMarksFor } from '../utils/mapViewModel.js';
import { buildTopicIndex } from '../utils/windowFirstTopics.js';
import { topicStyle, topicsOnRow } from './topicHost.js';

const TODAY = '2026-12-31';
const NE = 'North East';
const snow = (type, locationNames, over = {}) => ({
  type, label: type, family: 'SNOW', familyLabel: 'Snow', date: TODAY, eventType: 'SUNSET', regions: [NE], locationNames,
  ...over,
});
const mist = (type, locationNames) => ({
  type, label: type, family: 'MIST', familyLabel: 'Mist', date: TODAY, eventType: 'SUNSET', regions: [NE], locationNames,
});
const ROSTER = [1, 2, 3].map((id) => ({ id, name: `P${id}`, lat: 55, lng: -1.5, regionName: NE }));
const ROW = { id: 'r', kind: 'solar', date: TODAY, eventType: 'SUNSET', badges: [] };
const chips = (hotTopics, row = ROW) => topicsOnRow({
  row, hotTopics, topicIndex: buildTopicIndex(hotTopics), scopeNames: [NE], roster: ROSTER,
});

describe('topicsOnRow: one chip per served family', () => {
  const HOT = [
    snow('SNOW_TOPS', ['P1', 'P2'], { glance: { value: 'above 600 m' } }),
    mist('MIST', ['P3']),
    snow('SNOW_FRESH', ['P2', 'P3'], { glance: { value: '4 cm lying' } }),
    mist('SEA_MIST', ['P1']),
  ];

  it('groups by family in the served order of its first topic, keyed and named for the family', () => {
    const out = chips(HOT);
    expect(out.map((c) => [c.type, c.name])).toEqual([['SNOW', 'Snow'], ['MIST', 'Mist']]);
    expect(out[0].members).toEqual(['SNOW_TOPS', 'SNOW_FRESH']);
    expect(out[0].icon).toBe('SNOW_TOPS');
    expect(out[0].colour).toBe(topicStyle('SNOW_TOPS', 'x').colour);
  });

  it('marks the union of its members\' places, a shared place once, and is not sky-wide', () => {
    const [snowChip] = chips(HOT);
    expect(snowChip.wholeSky).toBe(false);
    expect(snowChip.places.map((p) => p.name).sort()).toEqual(['P1', 'P2', 'P3']);
    expect(snowChip.label).toBe('Snow, 3 places, includes Snow on the tops, Snow lying');
  });

  it('a single member is still named for the family, and says no "includes"', () => {
    const [only] = chips([snow('SNOW_FRESH', ['P1'])]);
    expect(only).toMatchObject({ type: 'SNOW', name: 'Snow', label: 'Snow, 1 place', icon: 'SNOW_FRESH' });
  });

  it('leaves a topic with no family as it was: its own type, name and no members', () => {
    const [dust] = chips([{
      type: 'DUST', label: 'Dust', date: TODAY, eventType: 'SUNSET', regions: [NE], locationNames: ['P1'],
    }]);
    expect(dust).toMatchObject({ type: 'DUST', name: 'Dust', label: 'Dust, 1 place' });
    expect(dust).not.toHaveProperty('members');
    expect(dust).not.toHaveProperty('icon');
  });

  it('marks each place with only the kinds that apply there', () => {
    const [snowChip] = chips(HOT);
    const marks = topicMarksFor([snowChip], ['SNOW'], []);
    const at = (name) => marksOf(marks, new Map(), { id: Number(name.slice(1)), name }).map((m) => m.kinds.map((k) => k.name));
    expect(at('P1')).toEqual([['Snow on the tops']]);
    expect(at('P2')).toEqual([['Snow on the tops', 'Snow lying']]);
    expect(at('P3')).toEqual([['Snow lying']]);
    expect(marksOf(marks, new Map(), { id: 2, name: 'P2' })).toHaveLength(1);
  });

  it('the place card says the applying kinds under one symbol, each with its served line', () => {
    const marks = marksOf(topicMarksFor(chips(HOT), ['SNOW'], []), new Map(), { id: 2, name: 'P2' });
    render(<MapPlaceTopics marks={marks} />);
    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent('Snow on the tops · above 600 m');
    expect(item).toHaveTextContent('Snow lying · 4 cm lying');
    expect(item.querySelectorAll('svg')).toHaveLength(1);
  });

  it('the place card with badges and family marks names each kind once and loses no served line', () => {
    const hot = [...HOT.slice(0, 1), snow('SNOW_FRESH', ['P2'], { glance: { value: '4 cm lying' } }),
      mist('MIST', ['P2']), mist('SEA_MIST', ['P2'])];
    const marks = marksOf(topicMarksFor(chips(hot), ['SNOW', 'MIST'], []), new Map(), { id: 2, name: 'P2' });
    const badges = [{ type: 'SNOW_TOPS', label: 'Snow on the tops' }, { type: 'MIST', label: 'Mist' }];
    render(<PlaceTopics badges={badges} marks={marks} />);
    const text = screen.getByTestId('map-callout-topics').textContent
      + screen.getByTestId('map-place-marks').textContent;
    expect(text.match(/Snow on the tops/g)).toHaveLength(1);
    expect(text).toContain('Snow on the tops · above 600 m');
    expect(screen.getByTestId('map-place-marks')).toHaveTextContent('Snow lying · 4 cm lying');
    expect(screen.getByTestId('map-place-marks')).toHaveTextContent('Sea mist');
    expect(screen.getByTestId('map-place-marks').textContent).not.toContain('Snow on the tops');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('draws the family mark with its icon, never the fallback dot', () => {
    const marks = marksOf(topicMarksFor(chips(HOT), ['SNOW'], []), new Map(), { id: 1, name: 'P1' });
    const reference = render(<MapTopicSymbols marks={[{ type: 'SNOW_TOPS', name: 'x' }]} />);
    const wanted = reference.container.querySelector('svg').innerHTML;
    reference.unmount();
    const { container } = render(<MapTopicSymbols marks={marks} />);
    expect(container.querySelector('svg').innerHTML).toBe(wanted);
    expect(container.querySelector('[data-topic="SNOW"]')).not.toBeNull();
  });
});
