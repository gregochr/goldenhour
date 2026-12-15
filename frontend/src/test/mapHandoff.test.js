import { describe, it, expect } from 'vitest';
import { inPlaceMapHandoff, optionalHandoffFields, planMapHandoff } from '../utils/mapHandoff.js';

const BASE = { targetType: 'SUNSET', date: '2026-08-08' };

// Optional plan fields: [field, a present value, the payload value expected, falsy values that must leave it absent]
const OPTIONAL = [
  ['frame', 'best', 'best', [undefined, null, '']],
  ['night', { date: '2026-08-08' }, { date: '2026-08-08' }, [undefined, null, false]],
  ['focusNames', ['A', 'B'], ['A', 'B'], [undefined, null, []]],
  ['focusPoints', [{ lat: 1, lon: 2 }], [{ lat: 1, lon: 2 }], [undefined, null, []]],
  ['filterAction', 'clear', 'clear', [undefined, null, '']],
  ['darkSky', true, true, [undefined, null, false]],
  ['warnFilter', { id: 'w1' }, { id: 'w1' }, [undefined, null]],
  ['topicType', 'KING_TIDE', 'KING_TIDE', [undefined, null, '']],
];

describe('planMapHandoff', () => {
  it('builds the plain door payload with the four nullable lens fields as null and nothing optional', () => {
    const payload = planMapHandoff(BASE, 7);
    expect(payload).toEqual({
      source: 'plan',
      eventType: 'SUNSET',
      date: '2026-08-08',
      region: null,
      minRating: null,
      limitMinutes: null,
      locationName: null,
      nonce: 7,
    });
    expect(Object.keys(payload)).toEqual([
      'source', 'eventType', 'date', 'region', 'minRating', 'limitMinutes', 'locationName', 'nonce',
    ]);
  });

  it('carries the lens values through when present, keeping a zero minRating and limitMinutes', () => {
    const payload = planMapHandoff({
      ...BASE, region: 'Northumberland', minRating: 0, limitMinutes: 0, locationName: 'Bamburgh',
    }, 1);
    expect(payload.region).toBe('Northumberland');
    expect(payload.minRating).toBe(0);
    expect(payload.limitMinutes).toBe(0);
    expect(payload.locationName).toBe('Bamburgh');
  });

  it('turns undefined lens fields into null', () => {
    const payload = planMapHandoff({
      ...BASE, region: undefined, minRating: undefined, limitMinutes: undefined, locationName: undefined,
    }, 1);
    expect(payload.region).toBeNull();
    expect(payload.minRating).toBeNull();
    expect(payload.limitMinutes).toBeNull();
    expect(payload.locationName).toBeNull();
  });

  it('keeps the payload keys in the same order with every optional field present, nonce last', () => {
    const payload = planMapHandoff({
      ...BASE,
      frame: 'best',
      night: { a: 1 },
      focusNames: ['A'],
      focusPoints: [{ lat: 1 }],
      filterAction: 'clear',
      darkSky: true,
      warnFilter: { id: 1 },
      topicType: 'AURORA',
    }, 3);
    expect(Object.keys(payload)).toEqual([
      'source', 'eventType', 'date', 'region', 'minRating', 'limitMinutes', 'locationName',
      'frame', 'night', 'focusNames', 'focusPoints', 'filterAction', 'darkSky', 'warnFilter', 'topicType',
      'nonce',
    ]);
  });

  it.each(OPTIONAL)('%s is carried when present', (field, value, expected) => {
    const payload = planMapHandoff({ ...BASE, [field]: value }, 2);
    expect(payload[field]).toEqual(expected);
    expect(Object.keys(payload)).toContain(field);
  });

  describe.each(OPTIONAL)('%s is absent, never null or undefined', (field, _value, _expected, falsy) => {
    it.each(falsy.map((v) => [String(v === undefined ? 'undefined' : JSON.stringify(v)), v]))(
      'when the door carries %s', (_label, v) => {
        const payload = planMapHandoff({ ...BASE, [field]: v }, 2);
        expect(Object.keys(payload)).not.toContain(field);
        expect(field in payload).toBe(false);
      },
    );
  });

  it('darkSky is the literal true, not the door value', () => {
    expect(planMapHandoff({ ...BASE, darkSky: 'yes' }, 1).darkSky).toBe(true);
  });

  it('shares the focus arrays by reference, as the original spread did', () => {
    const focusNames = ['A'];
    expect(planMapHandoff({ ...BASE, focusNames }, 1).focusNames).toBe(focusNames);
  });

  it('puts the nonce it was given on the payload', () => {
    expect(planMapHandoff(BASE, 0).nonce).toBe(0);
    expect(planMapHandoff(BASE, 41).nonce).toBe(41);
  });
});

describe('inPlaceMapHandoff', () => {
  it('builds a map-sourced payload carrying no lens fields', () => {
    const payload = inPlaceMapHandoff({ ...BASE, locationName: 'Bamburgh', region: 'X', minRating: 4 }, 5);
    expect(payload).toEqual({
      source: 'map',
      eventType: 'SUNSET',
      date: '2026-08-08',
      locationName: 'Bamburgh',
      nonce: 5,
    });
    expect(Object.keys(payload)).toEqual(['source', 'eventType', 'date', 'locationName', 'nonce']);
  });

  it('turns an absent locationName into null', () => {
    expect(inPlaceMapHandoff(BASE, 1).locationName).toBeNull();
    expect(inPlaceMapHandoff({ ...BASE, locationName: undefined }, 1).locationName).toBeNull();
  });

  it('carries night before the nonce when present', () => {
    const night = { date: '2026-08-08' };
    const payload = inPlaceMapHandoff({ ...BASE, night }, 9);
    expect(payload.night).toBe(night);
    expect(Object.keys(payload)).toEqual(['source', 'eventType', 'date', 'locationName', 'night', 'nonce']);
  });

  it.each([[undefined], [null], [false]])('leaves night absent, never null, when the door carries %s', (v) => {
    const payload = inPlaceMapHandoff({ ...BASE, night: v }, 1);
    expect(Object.keys(payload)).not.toContain('night');
  });

  it('puts the nonce it was given on the payload', () => {
    expect(inPlaceMapHandoff(BASE, 0).nonce).toBe(0);
  });
});

describe('optionalHandoffFields', () => {
  it('is an empty object for a plain door', () => {
    expect(optionalHandoffFields(BASE)).toEqual({});
    expect(Object.keys(optionalHandoffFields(BASE))).toEqual([]);
  });

  it.each(OPTIONAL)('%s appears alone when it is the only field present', (field, value, expected) => {
    const fields = optionalHandoffFields({ ...BASE, [field]: value });
    expect(Object.keys(fields)).toEqual([field]);
    expect(fields[field]).toEqual(expected);
  });

  it.each(OPTIONAL)('%s is not in the result for a falsy value', (field, _value, _expected, falsy) => {
    falsy.forEach((v) => {
      expect(Object.keys(optionalHandoffFields({ ...BASE, [field]: v }))).toEqual([]);
    });
  });

  it('ignores the fields the payload owns', () => {
    expect(optionalHandoffFields({ ...BASE, region: 'X', minRating: 3, limitMinutes: 20, locationName: 'L' }))
      .toEqual({});
  });
});
