import { describe, it, expect } from 'vitest';
import { inPlaceMapHandoff, optionalHandoffFields, planMapHandoff } from '../utils/mapHandoff.js';

const BASE = { targetType: 'SUNSET', date: '2026-08-08' };

const NIGHT = { date: '2026-08-08' };
const NAMES = ['A', 'B'];
const POINTS = [{ lat: 1, lon: 2 }];
const WARN = { id: 'w1' };

// Optional plan fields: [field, a present value, falsy values that must leave it absent]. Object and
// array values are passed through by reference; `darkSky` is the literal true.
const OPTIONAL = [
  ['frame', 'best', [undefined, null, '']],
  ['noBestBet', true, [undefined, null, false]],
  ['night', NIGHT, [undefined, null, false]],
  ['focusNames', NAMES, [undefined, null, []]],
  ['focusPoints', POINTS, [undefined, null, []]],
  ['filterAction', 'clear', [undefined, null, '']],
  ['darkSky', true, [undefined, null, false]],
  ['warnFilter', WARN, [undefined, null, false, '']],
  ['topicType', 'KING_TIDE', [undefined, null, '']],
];

const EVERYTHING = {
  ...BASE,
  frame: 'best',
  noBestBet: true,
  night: NIGHT,
  focusNames: NAMES,
  focusPoints: POINTS,
  filterAction: 'clear',
  darkSky: true,
  warnFilter: WARN,
  topicType: 'AURORA',
};

const label = (v) => (v === undefined ? 'undefined' : JSON.stringify(v));

describe('planMapHandoff', () => {
  it('builds the plain door payload with the four nullable lens fields as null and nothing optional', () => {
    const payload = planMapHandoff(BASE);
    expect(payload).toEqual({
      source: 'plan',
      eventType: 'SUNSET',
      date: '2026-08-08',
      region: null,
      minRating: null,
      limitMinutes: null,
      locationName: null,
    });
    expect(Object.keys(payload)).toEqual([
      'source', 'eventType', 'date', 'region', 'minRating', 'limitMinutes', 'locationName',
    ]);
  });

  it('carries the lens values through when present, keeping a zero minRating and limitMinutes', () => {
    const payload = planMapHandoff({
      ...BASE, region: 'Northumberland', minRating: 0, limitMinutes: 0, locationName: 'Bamburgh',
    });
    expect(payload.region).toBe('Northumberland');
    expect(payload.minRating).toBe(0);
    expect(payload.limitMinutes).toBe(0);
    expect(payload.locationName).toBe('Bamburgh');
  });

  it('keeps an empty-string region and locationName, which ?? passes through and || would turn into null', () => {
    const payload = planMapHandoff({ ...BASE, region: '', locationName: '' });
    expect(payload.region).toBe('');
    expect(payload.locationName).toBe('');
  });

  it('turns undefined and null lens fields into null', () => {
    const payload = planMapHandoff({
      ...BASE, region: undefined, minRating: undefined, limitMinutes: null, locationName: undefined,
    });
    expect(payload.region).toBeNull();
    expect(payload.minRating).toBeNull();
    expect(payload.limitMinutes).toBeNull();
    expect(payload.locationName).toBeNull();
  });

  it('keeps the optional fields after the lens fields, in payload order', () => {
    const payload = planMapHandoff(EVERYTHING);
    expect(Object.keys(payload)).toEqual([
      'source', 'eventType', 'date', 'region', 'minRating', 'limitMinutes', 'locationName',
      'frame', 'noBestBet', 'night', 'focusNames', 'focusPoints', 'filterAction', 'darkSky', 'warnFilter', 'topicType',
    ]);
  });

  it.each(OPTIONAL)('%s is carried when present', (field, value) => {
    const payload = planMapHandoff({ ...BASE, [field]: value });
    expect(payload[field]).toBe(value);
    expect(Object.keys(payload)).toContain(field);
  });

  describe.each(OPTIONAL)('%s is absent, never null or undefined', (field, _value, falsy) => {
    it.each(falsy.map((v) => [label(v), v]))('when the door carries %s', (_label, v) => {
      const payload = planMapHandoff({ ...BASE, [field]: v });
      expect(Object.keys(payload)).not.toContain(field);
      expect(field in payload).toBe(false);
    });
  });

  it('darkSky is the literal true, not the door value', () => {
    expect(planMapHandoff({ ...BASE, darkSky: 'yes' }).darkSky).toBe(true);
  });
});

describe('inPlaceMapHandoff', () => {
  it('builds a map-sourced payload carrying no lens fields', () => {
    const payload = inPlaceMapHandoff({ ...BASE, locationName: 'Bamburgh', region: 'X', minRating: 4 });
    expect(payload).toEqual({
      source: 'map',
      eventType: 'SUNSET',
      date: '2026-08-08',
      locationName: 'Bamburgh',
    });
    expect(Object.keys(payload)).toEqual(['source', 'eventType', 'date', 'locationName']);
  });

  it('turns an absent or undefined locationName into null and keeps an empty one', () => {
    expect(inPlaceMapHandoff(BASE).locationName).toBeNull();
    expect(inPlaceMapHandoff({ ...BASE, locationName: undefined }).locationName).toBeNull();
    expect(inPlaceMapHandoff({ ...BASE, locationName: '' }).locationName).toBe('');
  });

  it('carries night, by reference, after locationName when present', () => {
    const payload = inPlaceMapHandoff({ ...BASE, night: NIGHT });
    expect(payload.night).toBe(NIGHT);
    expect(Object.keys(payload)).toEqual(['source', 'eventType', 'date', 'locationName', 'night']);
  });

  it.each([[undefined], [null], [false]])('leaves night absent, never null, when the door carries %s', (v) => {
    expect(Object.keys(inPlaceMapHandoff({ ...BASE, night: v }))).not.toContain('night');
  });

  it('drops every plan-only optional field, even when the door carries all of them', () => {
    const payload = inPlaceMapHandoff(EVERYTHING);
    expect(Object.keys(payload)).toEqual(['source', 'eventType', 'date', 'locationName', 'night']);
    // The caller adds the nonce as the last key.
    expect(Object.keys({ ...payload, nonce: 4 })).toEqual([
      'source', 'eventType', 'date', 'locationName', 'night', 'nonce',
    ]);
  });
});

describe('optionalHandoffFields', () => {
  it('is an empty object for a plain door', () => {
    expect(optionalHandoffFields(BASE)).toEqual({});
    expect(Object.keys(optionalHandoffFields(BASE))).toEqual([]);
  });

  it.each(OPTIONAL)('%s appears alone when it is the only field present', (field, value) => {
    const fields = optionalHandoffFields({ ...BASE, [field]: value });
    expect(Object.keys(fields)).toEqual([field]);
    expect(fields[field]).toBe(value);
  });

  it.each(OPTIONAL)('%s is not in the result for a falsy value', (field, _value, falsy) => {
    falsy.forEach((v) => {
      expect(Object.keys(optionalHandoffFields({ ...BASE, [field]: v }))).toEqual([]);
    });
  });

  it('ignores the fields the payload owns', () => {
    const fields = optionalHandoffFields({ ...BASE, region: 'X', minRating: 3, limitMinutes: 20, locationName: 'L' });
    expect(Object.keys(fields)).toEqual([]);
    expect(fields).toEqual({});
  });
});
