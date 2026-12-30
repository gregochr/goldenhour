/**
 * The order in which {@code buildPlanConflict} gives up: the reach question is asked of an empty pool and
 * its "nothing to say" is final, so the rating floor is never blamed for a pool that reach (or nothing
 * at all) left empty. Companion to planConflicts.test.js and planConflictsEdges.test.js.
 */
import { describe, it, expect } from 'vitest';
import { buildPlanConflict } from '../utils/planConflicts.js';

const SPOT = { locationId: 1, locationName: 'Bamburgh Beach', rating: 3, driveMinutes: 100 };

const emptyPool = {
  kicker: 'Tomorrow', when: 'sunset', time: '20:41', allSpots: [SPOT], pool: [], spots: [],
};

const shutByFloor = { ...emptyPool, pool: [SPOT] };

const ask = (card, args) => buildPlanConflict({
  cards: [card], floorId: '4', minRating: 4, ...args,
});

describe('buildPlanConflict guards', () => {
  it.each([
    ['the tier is Any', { tierId: 'any', limitMinutes: null }],
    ['the tier has no threshold', { tierId: '45', limitMinutes: null }],
    ['the tier id is unknown', { tierId: 'sideways', limitMinutes: 45 }],
  ])('says nothing about the floor over an empty pool when %s', (_label, args) => {
    expect(ask(emptyPool, args)).toBeNull();
  });

  it('answers the reach question before the floor is looked at', () => {
    const message = ask(emptyPool, {
      tierId: '45', limitMinutes: 45, floorId: 'any', minRating: null,
    });
    expect(message.id).toBe('reach');
  });

  it.each([
    ['false is kept, though drives exist', false, 'best is'],
    ['true is kept', true, 'best in reach is'],
    ['absent asks the spots', undefined, 'best in reach is'],
    ['null asks the spots', null, 'best in reach is'],
  ])('reads the reader-level reach answer: %s', (_label, reachMeasured, words) => {
    const message = ask(shutByFloor, { tierId: '45', limitMinutes: 45, reachMeasured });
    expect(message.line.text).toBe(`rated Worth it · ${words} Maybe, Bamburgh Beach, tomorrow sunset 20:41`);
  });

  it('builds a new result every call', () => {
    const args = { tierId: 'any', limitMinutes: null };
    const first = ask(shutByFloor, args);
    const second = ask(shutByFloor, args);
    expect(second).toStrictEqual(first);
    expect(second).not.toBe(first);
    expect(second.line.action).not.toBe(first.line.action);
  });
});
