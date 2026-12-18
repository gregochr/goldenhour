import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  NO_TOPIC_SELECTION, topicSelectionReducer as reduce, useTopicSelection,
} from '../hooks/useTopicSelection.js';

/**
 * The selection is a set, written only through named actions (map-topics-back-plan.md T3): the pure reducer first, then
 * the hook's effects (reconcile, the daylight High-water row) and its sentences.
 */

const SEAS = 'BIG_SEAS';
const state = (over = {}) => ({ ...NO_TOPIC_SELECTION, ...over });
const run = (start, ...actions) => actions.reduce((s, a) => reduce(s, a), start);

describe('topicSelectionReducer', () => {
  it('toggle adds a second type behind the first and removes only the one pressed', () => {
    const one = reduce(NO_TOPIC_SELECTION, { type: 'toggle', topic: 'MIST' });
    expect(one.types).toEqual(['MIST']);
    const two = reduce(one, { type: 'toggle', topic: 'SNOW_FRESH' });
    expect(two.types).toEqual(['MIST', 'SNOW_FRESH']);
    expect(reduce(two, { type: 'toggle', topic: 'MIST' }).types).toEqual(['SNOW_FRESH']);
  });

  it('toggling Big seas is the reader\'s own choice: it spends the auto flag', () => {
    const auto = state({ types: [SEAS], bigSeasAuto: true });
    expect(reduce(auto, { type: 'toggle', topic: SEAS })).toEqual(state({ types: [], bigSeasAuto: false }));
    expect(reduce(state({ types: ['MIST'], bigSeasAuto: true }), { type: 'toggle', topic: 'MIST' }).bigSeasAuto).toBe(true);
  });

  it('door makes the selection exactly that one type and clears the High-water memory', () => {
    const before = state({ types: ['SNOW_FRESH', 'MIST'], bigSeasAuto: true, heldByHw: ['DUST'] });
    expect(reduce(before, { type: 'door', topic: 'MIST' })).toEqual(state({ types: ['MIST'] }));
  });

  it('hwArrive holds the types the row cannot show and adds Big seas as AUTO', () => {
    const after = reduce(state({ types: ['SNOW_FRESH', 'MIST'] }), { type: 'hwArrive', onWindow: [SEAS] });
    expect(after).toEqual({ types: [SEAS], bigSeasAuto: true, heldByHw: ['SNOW_FRESH', 'MIST'] });
  });

  it('hwArrive with nothing selected adds Big seas; with Big seas already on it changes nothing', () => {
    expect(reduce(NO_TOPIC_SELECTION, { type: 'hwArrive', onWindow: [SEAS] }))
      .toEqual({ types: [SEAS], bigSeasAuto: true, heldByHw: [] });
    const own = state({ types: [SEAS] });
    expect(reduce(own, { type: 'hwArrive', onWindow: [SEAS] })).toBe(own);
  });

  it('hwLeave removes an auto Big seas, brings back the held types on the new window in their old order, and empties the hold', () => {
    const onRow = state({ types: [SEAS], bigSeasAuto: true, heldByHw: ['SNOW_FRESH', 'MIST', 'DUST'] });
    expect(reduce(onRow, { type: 'hwLeave', onWindow: ['MIST', 'SNOW_FRESH'] }))
      .toEqual(state({ types: ['SNOW_FRESH', 'MIST'] }));
  });

  it('hwLeave keeps a Big seas the reader chose', () => {
    const own = state({ types: [SEAS], bigSeasAuto: false, heldByHw: ['MIST'] });
    expect(reduce(own, { type: 'hwLeave', onWindow: ['MIST', SEAS] })).toEqual(state({ types: [SEAS, 'MIST'] }));
  });

  it('hwLeave is the same object when there is nothing to undo', () => {
    const plain = state({ types: ['MIST'] });
    expect(reduce(plain, { type: 'hwLeave', onWindow: ['MIST'] })).toBe(plain);
  });

  it('reconcile drops only the types off the window, and a locked type', () => {
    const before = state({ types: ['MIST', 'SNOW_FRESH', 'KING_TIDE'], bigSeasAuto: false });
    expect(reduce(before, { type: 'reconcile', onWindow: ['MIST', 'KING_TIDE'], locked: ['KING_TIDE'] }).types)
      .toEqual(['MIST']);
  });

  it('reconcile returns the SAME object when nothing drops (no render loop)', () => {
    const before = state({ types: ['MIST'] });
    expect(reduce(before, { type: 'reconcile', onWindow: ['MIST', 'DUST'], locked: [] })).toBe(before);
  });

  it('reconcile that drops Big seas spends the auto flag', () => {
    const before = state({ types: [SEAS, 'MIST'], bigSeasAuto: true });
    expect(reduce(before, { type: 'reconcile', onWindow: ['MIST'], locked: [] }))
      .toEqual(state({ types: ['MIST'], bigSeasAuto: false }));
  });

  it('clear empties everything, and is the same object when already empty', () => {
    expect(reduce(state({ types: ['MIST'], bigSeasAuto: true, heldByHw: ['DUST'] }), { type: 'clear' }))
      .toEqual(NO_TOPIC_SELECTION);
    expect(reduce(NO_TOPIC_SELECTION, { type: 'clear' })).toBe(NO_TOPIC_SELECTION);
    expect(reduce(NO_TOPIC_SELECTION, { type: 'nonsense' })).toBe(NO_TOPIC_SELECTION);
  });

  it('door, High-water arrival and reconcile in ONE commit fold into one answer, in dispatch order', () => {
    const start = state({ types: ['SNOW_FRESH', 'MIST'] });
    const folded = run(
      start,
      { type: 'door', topic: SEAS },
      { type: 'hwArrive', onWindow: [SEAS] },
      { type: 'reconcile', onWindow: [SEAS], locked: [] },
    );
    // The door's Big seas is the reader's, not the row's: it is not auto, and nothing is held.
    expect(folded).toEqual(state({ types: [SEAS] }));
    // The same three with no door: the arrival holds both and adds Big seas, and reconcile finds nothing to drop.
    const noDoor = run(start, { type: 'hwArrive', onWindow: [SEAS] }, { type: 'reconcile', onWindow: [SEAS], locked: [] });
    expect(noDoor).toEqual({ types: [SEAS], bigSeasAuto: true, heldByHw: ['SNOW_FRESH', 'MIST'] });
  });
});

const chip = (type, name = type, extra = {}) => ({
  type, name, label: name, wholeSky: false, bigSeas: type === SEAS, ...extra,
});
const MIST = chip('MIST', 'Mist');
const SNOW = chip('SNOW_FRESH', 'Fresh snow');
const SEAS_CHIP = chip(SEAS, 'Big seas · HW 12:40');

function setup(initial) {
  const announce = vi.fn();
  const view = renderHook((props) => useTopicSelection({
    rowId: 'r1', onHighWaterRow: false, dataReady: true, announce, ...props,
  }), { initialProps: initial });
  return { announce, ...view };
}

describe('useTopicSelection: presses and the sentences', () => {
  it('a press adds a type, and the sentence says what is showing; a second press off says what is left', () => {
    const { result, announce } = setup({ chips: [MIST, SNOW] });
    act(() => result.current.toggle('SNOW_FRESH'));
    act(() => result.current.toggle('MIST'));
    expect(result.current.types).toEqual(['SNOW_FRESH', 'MIST']);
    expect(announce).toHaveBeenNthCalledWith(1, 'Fresh snow on. Showing Fresh snow.');
    expect(announce).toHaveBeenNthCalledWith(2, 'Mist on. Showing Fresh snow and Mist.');
    act(() => result.current.toggle('SNOW_FRESH'));
    expect(announce).toHaveBeenLastCalledWith('Fresh snow off. Showing Mist.');
    act(() => result.current.toggle('MIST'));
    expect(announce).toHaveBeenLastCalledWith('Mist off. No topics showing.');
  });

  it('the door replaces the set with one topic and says "Mist on."', () => {
    const { result, announce } = setup({ chips: [MIST, SNOW] });
    act(() => result.current.toggle('SNOW_FRESH'));
    act(() => result.current.door('MIST'));
    expect(result.current.types).toEqual(['MIST']);
    expect(announce).toHaveBeenLastCalledWith('Mist on.');
  });

  it('Escape\'s clear empties the set and says "Topics cleared."', () => {
    const { result, announce } = setup({ chips: [MIST, SNOW] });
    act(() => result.current.toggle('SNOW_FRESH'));
    act(() => result.current.toggle('MIST'));
    act(() => result.current.clear());
    expect(result.current.types).toEqual([]);
    expect(announce).toHaveBeenLastCalledWith('Topics cleared.');
  });
});

describe('useTopicSelection: reconciliation', () => {
  it('a type that leaves the window drops alone, with its own sentence; the others stay', () => {
    const { result, announce, rerender } = setup({ chips: [MIST, SNOW] });
    act(() => result.current.toggle('SNOW_FRESH'));
    act(() => result.current.toggle('MIST'));
    announce.mockClear();
    rerender({ chips: [SNOW], rowId: 'r2' });
    expect(result.current.types).toEqual(['SNOW_FRESH']);
    expect(announce).toHaveBeenCalledWith('Mist is not on this window.');
    announce.mockClear();
    rerender({ chips: [], rowId: 'r3' });
    expect(result.current.types).toEqual([]);
    expect(announce).toHaveBeenCalledWith('Fresh snow is not on this window.');
  });

  it('two types dropping together are one sentence', () => {
    const { result, announce, rerender } = setup({ chips: [MIST, SNOW] });
    act(() => result.current.toggle('SNOW_FRESH'));
    act(() => result.current.toggle('MIST'));
    announce.mockClear();
    rerender({ chips: [chip('DUST', 'Dust')], rowId: 'r2' });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Fresh snow and Mist are not on this window.');
  });

  it('an empty chip list while the rows or topics are still loading drops nothing', () => {
    const { result, rerender, announce } = setup({ chips: [MIST, SNOW] });
    act(() => result.current.toggle('MIST'));
    announce.mockClear();
    rerender({ chips: [], dataReady: false });
    expect(announce).not.toHaveBeenCalled();
    // The data lands with the chip back: the selection is intact.
    rerender({ chips: [MIST, SNOW], dataReady: true });
    expect(result.current.types).toEqual(['MIST']);
    expect(announce).not.toHaveBeenCalled();
  });

  it('a type that is locked (a LITE reader\'s tide) drops, and is never selectable', () => {
    const tide = chip('KING_TIDE', 'King tide');
    const { result, announce, rerender } = setup({ chips: [MIST, tide], lockedTypes: [] });
    act(() => result.current.toggle('KING_TIDE'));
    expect(result.current.types).toEqual(['KING_TIDE']);
    announce.mockClear();
    rerender({ chips: [MIST, tide], lockedTypes: ['KING_TIDE'] });
    expect(result.current.types).toEqual([]);
    expect(announce).toHaveBeenCalledWith('King tide is not on this window.');
  });
});

describe('useTopicSelection: the daylight High-water row', () => {
  it('round trip: Fresh snow is held, Big seas is auto; the next window drops Big seas and brings Fresh snow back', () => {
    const { result, announce, rerender } = setup({ chips: [SNOW, MIST, SEAS_CHIP] });
    act(() => result.current.toggle('SNOW_FRESH'));
    announce.mockClear();
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    expect(result.current.types).toEqual([SEAS]);
    expect(announce).toHaveBeenCalledWith('Fresh snow is not on this window. Big seas on.');
    announce.mockClear();
    rerender({ chips: [SNOW, MIST], onHighWaterRow: false, rowId: 's2' });
    expect(result.current.types).toEqual(['SNOW_FRESH']);
    expect(announce).toHaveBeenCalledWith('Fresh snow back on.');
  });

  it('a held type that is not on the next window does not come back, and says nothing', () => {
    const { result, announce, rerender } = setup({ chips: [SNOW, SEAS_CHIP] });
    act(() => result.current.toggle('SNOW_FRESH'));
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    announce.mockClear();
    rerender({ chips: [MIST], onHighWaterRow: false, rowId: 's2' });
    expect(result.current.types).toEqual([]);
    expect(announce).not.toHaveBeenCalled();
  });

  it('arriving with nothing selected still says "Big seas on."', () => {
    const { result, announce, rerender } = setup({ chips: [MIST, SEAS_CHIP] });
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    expect(result.current.types).toEqual([SEAS]);
    expect(announce).toHaveBeenCalledWith('Big seas on.');
  });

  it('a reader who toggles Big seas off and on keeps it past the row; the auto flag is spent', () => {
    const { result, rerender } = setup({ chips: [MIST, SEAS_CHIP] });
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    act(() => result.current.toggle(SEAS));
    act(() => result.current.toggle(SEAS));
    expect(result.current.types).toEqual([SEAS]);
    rerender({ chips: [MIST, SEAS_CHIP], onHighWaterRow: false, rowId: 's2' });
    expect(result.current.types).toEqual([SEAS]);
  });

  it('a second High-water row in a row does not say "Big seas on." again', () => {
    const { announce, rerender } = setup({ chips: [SEAS_CHIP] });
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    announce.mockClear();
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw2' });
    expect(announce).not.toHaveBeenCalled();
  });

  it('leaving waits for the data: a momentary empty list does not lose what was held', () => {
    const { result, rerender } = setup({ chips: [SNOW, SEAS_CHIP] });
    act(() => result.current.toggle('SNOW_FRESH'));
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    rerender({ chips: [], onHighWaterRow: false, rowId: 's2', dataReady: false });
    expect(result.current.types).toEqual([]);
    rerender({ chips: [SNOW], onHighWaterRow: false, rowId: 's2', dataReady: true });
    expect(result.current.types).toEqual(['SNOW_FRESH']);
  });
});

describe('useTopicSelection: waiting for a window and for the data', () => {
  it('⚠️ no active row (the High-water row expired for a commit) restores nothing, drops nothing and loses nothing', () => {
    const { result, announce, rerender } = setup({ chips: [SNOW, SEAS_CHIP] });
    act(() => result.current.toggle('SNOW_FRESH'));
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    announce.mockClear();
    // The row vanishes: no row, no chips, not the High-water row, but the data is still served.
    rerender({ chips: [], onHighWaterRow: false, rowId: null, dataReady: true });
    expect(announce).not.toHaveBeenCalled();
    // The next window carries Fresh snow: the held type comes back, Big seas (auto) goes.
    rerender({ chips: [SNOW, MIST], onHighWaterRow: false, rowId: 's2', dataReady: true });
    expect(result.current.types).toEqual(['SNOW_FRESH']);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Fresh snow back on.');
  });

  it('⚠️ a Big seas the reader chose survives a no-row commit, with no "not on this window"', () => {
    const { result, announce, rerender } = setup({ chips: [MIST, SEAS_CHIP] });
    act(() => result.current.toggle(SEAS));
    announce.mockClear();
    rerender({ chips: [], onHighWaterRow: false, rowId: null, dataReady: true });
    expect(announce).not.toHaveBeenCalled();
    rerender({ chips: [MIST, SEAS_CHIP], onHighWaterRow: false, rowId: 's2', dataReady: true });
    expect(result.current.types).toEqual([SEAS]);
    expect(announce).not.toHaveBeenCalled();
  });

  it('⚠️ chips alone (Big seas comes from the big-seas block, not hotTopics) are not "ready": no wipe while topics are absent', () => {
    const { result, announce, rerender } = setup({ chips: [MIST, SNOW, SEAS_CHIP] });
    act(() => result.current.toggle('MIST'));
    act(() => result.current.toggle('SNOW_FRESH'));
    announce.mockClear();
    rerender({ chips: [SEAS_CHIP], dataReady: false });
    expect(announce).not.toHaveBeenCalled();
    rerender({ chips: [MIST, SNOW, SEAS_CHIP], dataReady: true });
    expect(result.current.types).toEqual(['MIST', 'SNOW_FRESH']);
    expect(announce).not.toHaveBeenCalled();
  });

  it('arriving with Big seas already on says only what is held, never "Big seas on."', () => {
    const { result, announce, rerender } = setup({ chips: [SNOW, SEAS_CHIP] });
    act(() => result.current.toggle(SEAS));
    act(() => result.current.toggle('SNOW_FRESH'));
    announce.mockClear();
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Fresh snow is not on this window.');
  });

  it('arriving with only Big seas on says nothing at all', () => {
    const { result, announce, rerender } = setup({ chips: [MIST, SEAS_CHIP] });
    act(() => result.current.toggle(SEAS));
    announce.mockClear();
    rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    expect(announce).not.toHaveBeenCalled();
  });
});

describe('useTopicSelection: three writers in one commit', () => {
  it('the door, the High-water arrival and a reconcile fold into one state, in MapView\'s effect order', () => {
    const { result, announce, rerender } = setup({ chips: [MIST, SNOW, SEAS_CHIP] });
    act(() => result.current.toggle('SNOW_FRESH'));
    announce.mockClear();
    // One batch: the door fires (a press path) and the window becomes the High-water row (its only chip is Big seas).
    act(() => {
      result.current.door('MIST');
      rerender({ chips: [SEAS_CHIP], onHighWaterRow: true, rowId: 'hw1' });
    });
    // Mist (the door's type) is held, Big seas is auto, and the old Fresh snow is not resurrected.
    expect(result.current.types).toEqual([SEAS]);
    rerender({ chips: [MIST, SNOW], onHighWaterRow: false, rowId: 's2' });
    expect(result.current.types).toEqual(['MIST']);
    expect(announce).toHaveBeenLastCalledWith('Mist back on.');
  });
});

