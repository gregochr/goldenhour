import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMapTopicData } from '../hooks/useMapTopicData.js';
import { EMPTY_POINTS } from '../utils/mapViewModel.js';
import { NO_HW_TICKS } from '../utils/mapViewConstants.js';

const LOCATIONS = [{ id: 1, name: 'Bamburgh', regionName: 'North East' }];
const SPOTS = [{ id: 1, name: 'Bamburgh', regionName: 'North East' }];
const AREA = [];

/** A pane with nothing served: the roster is what the branches under test choose. */
const base = {
  hotTopics: [], heat: null, heatArea: false, reachById: null, origin: null, locations: LOCATIONS,
  activeMapEvent: null, palette: 'dark', bigSeasDay: null, tideLocked: false, mapEvents: [], bigSeas: undefined,
  mapTodayStr: '2026-10-22', auroraNight: null,
};
const draw = (over = {}) => renderHook((props) => useMapTopicData(props), { initialProps: { ...base, ...over } });

describe('useMapTopicData', () => {
  it('takes the whole catalogue as the roster with no heat, and draws no chip and no tick', () => {
    const { result } = draw();
    expect(result.current.topicRoster).toBe(LOCATIONS);
    expect(result.current.locationsById.get(1)).toBe(LOCATIONS[0]);
    expect(result.current.topicChips).toEqual([]);
    expect(result.current.pulldownHwTicks).toBe(NO_HW_TICKS);
  });

  it.each([
    ['the heat spots', false, SPOTS],
    ['the area’s spots', true, AREA],
  ])('scopes the roster to %s when the heat is on', (_name, heatArea, expected) => {
    const { result } = draw({ heat: { enabled: true, spots: SPOTS, areaSpots: AREA }, heatArea });
    expect(result.current.topicRoster).toBe(expected);
  });

  it('has an empty roster where the chosen list is missing', () => {
    const { result } = draw({ heat: { enabled: true }, heatArea: true });
    expect(result.current.topicRoster).toBe(EMPTY_POINTS);
  });

  it('returns the window index of the served topics, for the place card', () => {
    const topic = { type: 'DUST', label: 'Saharan dust', date: '2026-10-22', eventType: 'SUNSET' };
    const palette = { topicSwatch: {}, topicFallback: '#000' };
    const { result } = draw({ hotTopics: [topic], palette });
    expect(result.current.topicIndex.get('2026-10-22:SUNSET')).toEqual([topic]);
  });

  it('keeps the map and the chips between renders with the same inputs', () => {
    const props = { ...base };
    const { result, rerender } = draw(props);
    const first = result.current;
    rerender(props);
    expect(result.current.locationsById).toBe(first.locationsById);
    expect(result.current.topicChips).toBe(first.topicChips);
  });
});
