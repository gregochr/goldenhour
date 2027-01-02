import { describe, it, expect } from 'vitest';
import { calloutFacts } from '../utils/mapCallout.js';

/** A journey with no walk recorded unless one is named. */
const trip = (driveMinutes, walkMinutes = null) => ({ driveMinutes, walkMinutes });

/** The callout's facts row compared whole: order, wording and the keys that must be absent. */
const EVENT = '2026-10-23T16:00:00';
const facts = (extra) => calloutFacts({ journey: trip(75), eventTimeIso: EVENT, eventType: 'SUNSET', ...extra });

describe('calloutFacts: whole rows', () => {
  it('gives drive, leave by and dark sky in order, the leave fact with its arrival parts last', () => {
    const out = facts({ distanceMiles: 40, bortleClass: 3 });
    expect(out.map((f) => f.key)).toEqual(['drive', 'leave', 'dark']);
    expect(out[0]).toStrictEqual({ key: 'drive', label: 'Drive', value: '1h 15min · 40 mi' });
    expect(Object.keys(out[1])).toEqual(['key', 'label', 'value', 'arrive', 'setupMinutes', 'eventWord']);
    expect(out[1]).toMatchObject({ arrive: '16:40', setupMinutes: 20, eventWord: 'sunset' });
  });

  it('says the drive point and drops the miles', () => {
    expect(facts({ distanceMiles: 40, driveTo: 'Glenridding' })[0].value).toBe('1h 15min to Glenridding');
  });

  it('omits the arrival keys for an unknown event word', () => {
    expect(Object.keys(facts({ eventType: 'ASTRO' })[1])).toEqual(['key', 'label', 'value']);
    expect(Object.keys(facts({ eventType: null })[1])).toEqual(['key', 'label', 'value']);
  });

  it('has no leave fact without an event time, and no drive or leave for a past or unmeasured window', () => {
    expect(facts({ eventTimeIso: null })).toStrictEqual([{ key: 'drive', label: 'Drive', value: '1h 15min' }]);
    expect(facts({ past: true })).toStrictEqual([]);
    expect(facts({ journey: trip(undefined) })).toStrictEqual([]);
  });
});
