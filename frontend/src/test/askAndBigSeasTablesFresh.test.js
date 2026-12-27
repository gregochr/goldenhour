import { describe, it, expect, beforeEach, vi } from 'vitest';

// Loaded afresh in each test so each module's own constant tables (night kinds, sheet heights, strong alert levels,
// the "no line" and "no chips" results) are evaluated during a test, where a changed entry can be seen.
let NIGHT_TYPE;
let PEEK_HEIGHT;
let auroraSeverityTier;
let askWindowOf;
let bigSeasFor;
let NO_BIG_SEAS_CHIPS;
let bigSeasChipItems;

beforeEach(async () => {
  vi.resetModules();
  ({ NIGHT_TYPE } = await import('../utils/askNights.js'));
  ({ PEEK_HEIGHT } = await import('../utils/askPeek.js'));
  ({ auroraSeverityTier } = await import('../utils/auroraChipLevel.js'));
  ({ askWindowOf } = await import('../utils/askMapContext.js'));
  ({ bigSeasFor } = await import('../utils/bigSeas.js'));
  ({ NO_BIG_SEAS_CHIPS, bigSeasChipItems } = await import('../utils/bigSeasChips.js'));
});

describe('askNights — the two night kinds', () => {
  it('names astro and aurora by the targetType a pick carries', () => {
    expect(NIGHT_TYPE).toEqual({ ASTRO: 'ASTRO', AURORA: 'AURORA' });
    expect(Object.isFrozen(NIGHT_TYPE)).toBe(true);
  });
});

describe('askPeek — the heights the sheet takes', () => {
  it('rests at 74, opens a section at 356 and an Ask section at 470', () => {
    expect(PEEK_HEIGHT).toEqual({ resting: 74, open: 356, ask: 470 });
  });
});

describe('auroraChipLevel — which alert levels read as strong', () => {
  it('reads STRONG, SEVERE and EXTREME as strong and everything else, or nothing, as moderate', () => {
    expect(auroraSeverityTier('STRONG')).toBe('strong');
    expect(auroraSeverityTier('SEVERE')).toBe('strong');
    expect(auroraSeverityTier('EXTREME')).toBe('strong');
    expect(auroraSeverityTier('MODERATE')).toBe('moderate');
    expect(auroraSeverityTier(null)).toBe('moderate');
  });
});

describe('askMapContext — the night window label', () => {
  it('puts the kind word after the pill label, so the two night rows of a date are told apart', () => {
    expect(askWindowOf({ date: '2026-11-07', kind: 'astro', eventType: 'ASTRO', label: 'Tonight' }))
      .toEqual({ date: '2026-11-07', eventType: 'ASTRO', label: 'Tonight · astro' });
    expect(askWindowOf({ date: '2026-11-07', kind: 'aur', eventType: 'AURORA', label: 'Tonight' }))
      .toEqual({ date: '2026-11-07', eventType: 'AURORA', label: 'Tonight · aurora' });
  });
});

describe('bigSeas — the answer when there is no line', () => {
  it('is one frozen "nothing" result: no form, no day, not aligned, nowhere to jump', () => {
    const none = bigSeasFor(null, { date: '2026-11-07', kind: 'solar' }, []);
    expect(none).toEqual({ form: null, day: null, aligned: false, jumpRow: null });
    expect(Object.isFrozen(none)).toBe(true);
    expect(bigSeasFor([], { date: '2026-11-07', kind: 'solar' }, [])).toBe(none);
  });
});

describe('bigSeasChips — the answer when there are no chips', () => {
  it('is one frozen empty list, shared by every case that draws none', () => {
    expect(NO_BIG_SEAS_CHIPS).toEqual([]);
    expect(Object.isFrozen(NO_BIG_SEAS_CHIPS)).toBe(true);
    expect(bigSeasChipItems(null, new Map(), 8, { kind: 'solar', eventType: 'SUNSET' })).toBe(NO_BIG_SEAS_CHIPS);
  });
});
