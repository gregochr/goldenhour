import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellDerivations from '../hooks/useShellDerivations.js';

/**
 * The shell's six page-level memos (shell-app-split-plan.md W3): each value, and which input change recomputes it.
 */
const SPOT_LAKES = { id: 1, name: 'Derwent Water', regionName: 'Lakes' };
const SPOT_COAST = { id: 2, name: 'Bamburgh', regionName: 'Northumberland' };
const CARD = {
  key: '2026-12-22:SUNRISE',
  kicker: 'Tue',
  when: '22 Dec',
  allBadges: [{ type: 'AURORA', label: 'Aurora', safetyNote: 'Do not look at the sun without a filter.' }],
};
const TOPICS = [{ type: 'AURORA', label: 'Aurora', date: '2026-12-22', eventType: 'SUNRISE', regions: [] }];
const base = () => ({
  allowedLocationIds: null,
  heatSpots: [SPOT_LAKES, SPOT_COAST],
  briefing: { days: [], hotTopics: [] },
  reachById: new Map(),
  origin: null,
  windowCards: [CARD],
});
const run = (inputs) => renderHook((q) => useShellDerivations(q), { initialProps: inputs });

describe('useShellDerivations', () => {
  it('picksFacts is null unless the body is picks-shaped, then the allowed count and the roster size', () => {
    expect(run(base()).result.current.picksFacts).toBeNull();
    expect(run({ ...base(), allowedLocationIds: [1] }).result.current.picksFacts).toEqual({ allowed: 1, total: 2 });
  });

  it('picksFacts is recomputed for a roster of a new size but not for a new array of the same length', () => {
    const inputs = { ...base(), allowedLocationIds: [1] };
    const { result, rerender } = run(inputs);
    const first = result.current.picksFacts;
    rerender({ ...inputs, heatSpots: [SPOT_COAST, SPOT_LAKES] });
    expect(result.current.picksFacts).toBe(first);
    rerender({ ...inputs, heatSpots: [SPOT_COAST, SPOT_LAKES, { id: 3, regionName: 'Dales' }] });
    expect(result.current.picksFacts).toEqual({ allowed: 1, total: 3 });
    expect(result.current.picksFacts).not.toBe(first);
  });

  it('outlierKeys names each neighbour-outlier slot as name|date|targetType, and is empty with no briefing', () => {
    const briefing = {
      days: [{
        date: '2026-12-22',
        eventSummaries: [{
          targetType: 'SUNRISE',
          regions: [{ slots: [
            { locationName: 'Bamburgh', neighbourOutlier: true },
            { locationName: 'Alnmouth', neighbourOutlier: false },
          ] }],
        }],
      }],
    };
    expect([...run({ ...base(), briefing }).result.current.outlierKeys]).toEqual(['Bamburgh|2026-12-22|SUNRISE']);
    expect(run({ ...base(), briefing: null }).result.current.outlierKeys.size).toBe(0);
  });

  it('outlierKeys follows briefing.days only: a new briefing object with the same days array keeps the Set', () => {
    const days = [];
    const { result, rerender } = run({ ...base(), briefing: { days, hotTopics: [] } });
    const first = result.current.outlierKeys;
    rerender({ ...base(), briefing: { days, hotTopics: [{ type: 'X' }] } });
    expect(result.current.outlierKeys).toBe(first);
    rerender({ ...base(), briefing: { days: [], hotTopics: [] } });
    expect(result.current.outlierKeys).not.toBe(first);
  });

  it('topicIndex buckets a topic onto its window key, and is empty with none', () => {
    const { topicIndex } = run({ ...base(), briefing: { days: [], hotTopics: TOPICS } }).result.current;
    expect([...topicIndex.keys()]).toEqual(['2026-12-22:SUNRISE']);
    expect(topicIndex.get('2026-12-22:SUNRISE')).toEqual(TOPICS);
    expect(run({ ...base(), briefing: null }).result.current.topicIndex.size).toBe(0);
  });

  it('topicIndex follows briefing.hotTopics only', () => {
    const hotTopics = [];
    const { result, rerender } = run({ ...base(), briefing: { days: [], hotTopics } });
    const first = result.current.topicIndex;
    rerender({ ...base(), briefing: { days: [{ date: 'x' }], hotTopics } });
    expect(result.current.topicIndex).toBe(first);
    rerender({ ...base(), briefing: { days: [], hotTopics: [] } });
    expect(result.current.topicIndex).not.toBe(first);
  });

  it('planScopeNames is the origin\'s own region away, and the planning area at home', () => {
    expect(run({ ...base(), origin: { name: 'Northumberland' } }).result.current.planScopeNames)
      .toEqual(['Northumberland']);
    expect(run(base()).result.current.planScopeNames).toEqual(['Lakes', 'Northumberland']);
  });

  it('planScopeNames recomputes when the spots, the reach map or the origin change, and not otherwise', () => {
    const inputs = base();
    const { result, rerender } = run(inputs);
    const first = result.current.planScopeNames;
    rerender({ ...inputs, briefing: { days: [], hotTopics: [] } });
    expect(result.current.planScopeNames).toBe(first);
    rerender({ ...inputs, heatSpots: [SPOT_LAKES] });
    expect(result.current.planScopeNames).toEqual(['Lakes']);
    const second = result.current.planScopeNames;
    rerender({ ...inputs, heatSpots: [SPOT_LAKES], reachById: new Map() });
    expect(result.current.planScopeNames).not.toBe(second);
    const third = result.current.planScopeNames;
    rerender({ ...inputs, heatSpots: [SPOT_LAKES], reachById: inputs.reachById, origin: { name: 'Dales' } });
    expect(result.current.planScopeNames).toEqual(['Dales']);
    expect(result.current.planScopeNames).not.toBe(third);
  });

  it('planWindowKeys is the set of card keys, recomputed only for a new windowCards array', () => {
    const inputs = base();
    const { result, rerender } = run(inputs);
    expect([...result.current.planWindowKeys]).toEqual(['2026-12-22:SUNRISE']);
    const first = result.current.planWindowKeys;
    rerender({ ...inputs, briefing: null });
    expect(result.current.planWindowKeys).toBe(first);
    rerender({ ...inputs, windowCards: [CARD, { ...CARD, key: '2026-12-22:SUNSET' }] });
    expect([...result.current.planWindowKeys]).toEqual(['2026-12-22:SUNRISE', '2026-12-22:SUNSET']);
  });

  it('safety names the first window whose badge carries a safety note, through the topic index and scope', () => {
    const { safety } = run({ ...base(), briefing: { days: [], hotTopics: TOPICS } }).result.current;
    expect(safety).toEqual({ note: 'Do not look at the sun without a filter.', window: 'Tue 22 Dec' });
  });

  it('safety is null when no badge carries a note', () => {
    const quiet = { ...CARD, allBadges: [{ type: 'AURORA', label: 'Aurora' }] };
    const { safety } = run({
      ...base(), briefing: { days: [], hotTopics: TOPICS }, windowCards: [quiet],
    }).result.current;
    expect(safety).toBeNull();
  });

  it('safety reads the topic index: with no topics the badge has no topic and is still kept', () => {
    const { safety } = run(base()).result.current;
    expect(safety).toEqual({ note: 'Do not look at the sun without a filter.', window: 'Tue 22 Dec' });
  });

  it('safety drops a region-scoped hazard the scope excludes, so it follows the scope names', () => {
    const tide = {
      ...CARD,
      allBadges: [{ type: 'KING_TIDE', label: 'King tide', safetyNote: 'Waves over the causeway.' }],
    };
    const topics = [{
      type: 'KING_TIDE', label: 'King tide', date: '2026-12-22', eventType: 'SUNRISE', regions: ['Dales'],
    }];
    const inputs = { ...base(), briefing: { days: [], hotTopics: topics }, windowCards: [tide] };
    expect(run(inputs).result.current.safety).toBeNull();
    expect(run({ ...inputs, origin: { name: 'Dales' } }).result.current.safety)
      .toEqual({ note: 'Waves over the causeway.', window: 'Tue 22 Dec' });
  });

  it('safety is recomputed when only the topics change, or only the scope changes, with the same cards', () => {
    const tide = {
      ...CARD,
      allBadges: [{ type: 'KING_TIDE', label: 'King tide', safetyNote: 'Waves over the causeway.' }],
    };
    const topic = (regions) => [{
      type: 'KING_TIDE', label: 'King tide', date: '2026-12-22', eventType: 'SUNRISE', regions,
    }];
    const cards = [tide];
    const inputs = { ...base(), briefing: { days: [], hotTopics: topic(['Dales']) }, windowCards: cards };
    const { result, rerender } = run(inputs);
    expect(result.current.safety).toBeNull();
    const lakes = topic(['Lakes']);
    rerender({ ...inputs, briefing: { days: [], hotTopics: lakes } });
    expect(result.current.safety).toEqual({ note: 'Waves over the causeway.', window: 'Tue 22 Dec' });
    rerender({ ...inputs, briefing: { days: [], hotTopics: lakes }, origin: { name: 'Dales' } });
    expect(result.current.safety).toBeNull();
  });

  it('safety names the new window when only windowCards changes', () => {
    const inputs = { ...base(), briefing: { days: [], hotTopics: TOPICS } };
    const { result, rerender } = run(inputs);
    expect(result.current.safety.window).toBe('Tue 22 Dec');
    rerender({ ...inputs, windowCards: [{ ...CARD, kicker: 'Wed', when: '23 Dec' }] });
    expect(result.current.safety).toEqual({ note: 'Do not look at the sun without a filter.', window: 'Wed 23 Dec' });
  });

  it('picksFacts changes when allowedLocationIds changes to an array of the same length', () => {
    const inputs = { ...base(), allowedLocationIds: [1] };
    const { result, rerender } = run(inputs);
    const first = result.current.picksFacts;
    rerender({ ...inputs, allowedLocationIds: [2] });
    expect(result.current.picksFacts).toEqual({ allowed: 1, total: 2 });
    expect(result.current.picksFacts).not.toBe(first);
  });

  it('planScopeNames drops a region the reach map measures beyond 180 minutes', () => {
    const reachById = new Map([[1, { driveMinutes: 300 }], [2, { driveMinutes: 60 }]]);
    expect(run({ ...base(), reachById }).result.current.planScopeNames).toEqual(['Northumberland']);
  });

  it('returns exactly the six memos', () => {
    expect(Object.keys(run(base()).result.current)).toEqual([
      'picksFacts', 'outlierKeys', 'topicIndex', 'planScopeNames', 'planWindowKeys', 'safety',
    ]);
  });
});
