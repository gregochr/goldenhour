import { describe, it, expect } from 'vitest';
import {
  MAX_MOVERS, TONE_DOWN, TONE_UP, movementChip, topMovers,
} from '../utils/movement.js';

/**
 * Run-to-run movement — the direction words behind the strip's change line (verdict-words-plan.md, phase 4).
 */

describe('movementChip — a direction, or nothing', () => {
  it('says improving for a rise and slipping for a fall, with no figure', () => {
    expect(movementChip(0.6)).toEqual({ tone: TONE_UP, word: 'improving' });
    expect(movementChip(-0.3)).toEqual({ tone: TONE_DOWN, word: 'slipping' });
  });

  it('gives the two directions different tones', () => {
    expect(TONE_UP).not.toBe(TONE_DOWN);
  });

  it('says nothing for a measured zero, or a delta that rounds to zero', () => {
    expect(movementChip(0)).toBeNull();
    expect(movementChip(0.04)).toBeNull();
    expect(movementChip(-0.04)).toBeNull();
  });

  it('counts the half-way boundary as a move', () => {
    expect(movementChip(0.05)).toEqual({ tone: TONE_UP, word: 'improving' });
  });

  it('says nothing when there is no delta at all', () => {
    expect(movementChip(null)).toBeNull();
    expect(movementChip(undefined)).toBeNull();
  });

  it.each([[Number.NaN], [Infinity], [-Infinity], ['0.6'], [{}]])('says nothing for %s', (delta) => {
    expect(movementChip(delta)).toBeNull();
  });
});

describe('topMovers — what the change line names', () => {
  const card = (key, label, regionName, delta) => ({
    key, label, movement: delta == null ? null : { regionName, delta },
  });

  it('ranks by the SIZE of the move, not by its direction or its position', () => {
    const movers = topMovers([
      card('a', 'Tonight Sunset', 'Cumbria', 0.2),
      card('b', 'Tomorrow Sunrise', 'North East', -0.9),
      card('c', 'Tomorrow Sunset', 'Yorkshire', 0.5),
    ]);
    expect(movers.map((m) => m.key)).toEqual(['b', 'c']);
    expect(movers[0].chip.word).toBe('slipping');
    expect(movers[0].regionName).toBe('North East');
  });

  it('names at most two — a line, not a list', () => {
    const movers = topMovers([
      card('a', 'A', 'R1', 1.0), card('b', 'B', 'R2', 0.9), card('c', 'C', 'R3', 0.8),
    ]);
    expect(movers).toHaveLength(MAX_MOVERS);
  });

  it('excludes a window that did not move', () => {
    // "Tonight Sunset unchanged in Cumbria" is a sentence about nothing.
    expect(topMovers([card('a', 'Tonight Sunset', 'Cumbria', 0)])).toEqual([]);
  });

  it('excludes a window with no delta at all', () => {
    expect(topMovers([card('a', 'Tonight Sunset', 'Cumbria', null)])).toEqual([]);
  });

  it('breaks a tie chronologically, which is the strip\'s only ordering', () => {
    // The sort is stable and `cards` arrives in payload order, so two equal moves keep the order
    // the thumbnails are drawn in. A second ordering on this surface is what §4.7 forbids.
    const movers = topMovers([
      card('a', 'Tonight Sunset', 'Cumbria', 0.4),
      card('b', 'Tomorrow Sunrise', 'North East', -0.4),
    ]);
    expect(movers.map((m) => m.key)).toEqual(['a', 'b']);
  });

  it('returns nothing for an absent card list rather than throwing', () => {
    expect(topMovers(undefined)).toEqual([]);
    expect(topMovers([])).toEqual([]);
  });
});

describe('topMovers — holes in the card list', () => {
  const card = (key, delta, regionName = 'North') => ({
    key, label: key, movement: { delta, regionName },
  });

  it('skips a null or undefined card and a card with no movement without throwing', () => {
    const movers = topMovers([null, undefined, { key: 'x', label: 'x' }, card('a', 1)]);
    expect(movers.map((m) => m.key)).toEqual(['a']);
  });

  it('is empty for a missing list', () => {
    expect(topMovers(null)).toEqual([]);
    expect(topMovers(undefined)).toEqual([]);
  });

  it('drops flat movers, ranks by size either way and keeps the first two', () => {
    const movers = topMovers([card('flat', 0), card('small', 0.5), card('big-down', -2), card('mid', 1)]);
    expect(movers.map((m) => m.key)).toEqual(['big-down', 'mid']);
    expect(movers[0].regionName).toBe('North');
    expect(movers[0].chip.word).toBe('slipping');
  });
});
