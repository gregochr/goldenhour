import { describe, it, expect } from 'vitest';
import {
  askDockEntryFor, askEntriesFor, askEntryFor, askEntryKindFor, isAskDocked, isAskUpsellOpen,
} from '../utils/askEntry.js';

/**
 * The pure derivations of Ask's entry (shell-app-split-plan.md W9a). Each arm is named and its literal answer
 * written out, so a changed operator or a dropped condition has a row that disagrees.
 */
const sheetInput = (over = {}) => ({
  availability: 'on',
  askLocked: false,
  askSurface: 'phone',
  operationsShown: false,
  mapOpen: false,
  ...over,
});

describe('the modal-sheet surface entry', () => {
  it.each([
    ['the phone bar while on', {}, 'bar'],
    ['the phone bar while down', { availability: 'down' }, 'bar'],
    ['the phone bar for a locked reader', { availability: 'locked', askLocked: true }, 'bar'],
    ['the tablet field', { askSurface: 'tablet' }, 'field'],
    ['the tablet field while down', { askSurface: 'tablet', availability: 'down' }, 'field'],
    ['the tablet field for a locked reader', { askSurface: 'tablet', availability: 'locked', askLocked: true }, 'field'],
    ['the tablet field over the map view', { askSurface: 'tablet', mapOpen: true }, 'field'],
    ['no bar over the phone map view', { mapOpen: true }, null],
    ['no bar on Operations', { operationsShown: true }, null],
    ['no field on Operations', { askSurface: 'tablet', operationsShown: true }, null],
    ['nothing on desktop', { askSurface: 'desktop' }, null],
    ['nothing on wide', { askSurface: 'wide' }, null],
    ['nothing while pending', { availability: 'pending' }, null],
    ['nothing while off', { availability: 'off' }, null],
  ])('%s', (_name, over, expected) => {
    expect(askEntryFor(sheetInput(over))).toBe(expected);
  });
});

describe('the docked surface', () => {
  it.each([
    ['desktop', true],
    ['wide', true],
    ['tablet', false],
    ['phone', false],
  ])('%s answers %s', (surface, expected) => {
    expect(isAskDocked(surface)).toBe(expected);
  });
});

const dockInput = (over = {}) => ({
  availability: 'on', askLocked: false, askDocked: true, operationsShown: false, ...over,
});

describe('the dock entry', () => {
  it.each([
    ['is there while on', {}, true],
    ['is there while down', { availability: 'down' }, true],
    ['is there for a locked reader', { availability: 'locked', askLocked: true }, true],
    ['is not there while pending', { availability: 'pending' }, false],
    ['is not there while off', { availability: 'off' }, false],
    ['is not there below 1024px', { askDocked: false }, false],
    ['is not there on Operations', { operationsShown: true }, false],
  ])('%s', (_name, over, expected) => {
    expect(askDockEntryFor(dockInput(over))).toBe(expected);
  });
});

describe('the entry kind', () => {
  it.each([
    ['the bar', 'bar', false, 'bar'],
    ['the tablet field', 'field', false, 'field'],
    ['the dock field', null, true, 'dock-field'],
    ['none', null, false, null],
  ])('%s', (_name, askEntry, askDockEntry, expected) => {
    expect(askEntryKindFor(askEntry, askDockEntry)).toBe(expected);
  });
});

const openInput = (over = {}) => ({
  askUpsellFor: 'field', askEntryKind: 'field', askLocked: true, askBlocked: false, ...over,
});

describe('whether the upsell is open', () => {
  it.each([
    ['open on the entry that was pressed', {}, true],
    ['closed when nothing was pressed', { askUpsellFor: null }, false],
    ['closed when nothing was pressed and no entry stands', { askUpsellFor: null, askEntryKind: null }, false],
    ['closed when the entry changed kind', { askEntryKind: 'dock-field' }, false],
    ['closed when the entry went', { askEntryKind: null }, false],
    ['closed when the lock lifted', { askLocked: false }, false],
    ['closed when the control is blocked', { askBlocked: true }, false],
  ])('%s', (_name, over, expected) => {
    expect(isAskUpsellOpen(openInput(over))).toBe(expected);
  });
});

describe('askEntriesFor', () => {
  const answer = (over) => askEntriesFor({
    availability: 'on', askSurface: 'wide', operationsShown: false, mapOpen: false, ...over,
  });

  it.each([
    ['a phone on the screen', { askSurface: 'phone' }, [false, 'bar', false, false]],
    ['a phone on the map', { askSurface: 'phone', mapOpen: true }, [false, null, false, false]],
    ['a tablet on the map', { askSurface: 'tablet', mapOpen: true }, [false, 'field', false, false]],
    ['a wide screen', {}, [false, null, true, true]],
    ['a locked reader', { availability: 'locked' }, [true, null, true, true]],
    ['Operations', { operationsShown: true }, [false, null, true, false]],
  ])('answers for %s', (_name, over, [askLocked, askEntry, askDocked, askDockEntry]) => {
    expect(answer(over)).toStrictEqual({
      askLocked, askEntry, askDocked, askDockEntry,
    });
  });
});
