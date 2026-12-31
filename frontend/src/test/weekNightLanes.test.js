/**
 * This week's night cards (utils/weekNightLanes.js): where Aurora and Meteors open, what their second line says in each
 * state of the served nights, and who gets a "Dark sky" card.
 */
import { describe, it, expect } from 'vitest';
import { withNightCards } from '../utils/weekNightLanes.js';
import { paletteFor } from '../utils/palette.js';

const TODAY = '2026-12-31';
const SUNDAY = '2027-01-03';
const palette = paletteFor('dark');
const columns = [TODAY, '2027-01-01', '2027-01-02', SUNDAY].map((date) => ({ date, live: true }));

const lane = (type, date, over = {}) => ({
  key: `${type}:${date}`, type, name: type, detail: 'detail', dates: [date], topicDate: date, showerName: null,
  night: true, ...over,
});
const best = (name, rating) => ({ locationId: 1, name, rating });
const scored = (place, byTier = {}) => ({ scored: true, verdict: 'MAYBE', best: place, byTier, order: [] });
const night = (date, over = {}) => ({
  date, darkSky: scored(best('Copt Hill', 4)), aurora: null, nightEvent: null, ...over,
});

const build = (lanes, args = {}) => withNightCards(lanes, {
  nights: [], interests: { darkSkyNights: false }, tierMinutes: null, columns, palette, todayStr: TODAY, hasDoor: true,
  ...args,
});

describe('aurora', () => {
  const auroraNight = night(TODAY, { aurora: scored(best('Portland Boathouse', 3)) });

  it('opens Night on its own date, on the Aurora layer, with the best place', () => {
    const [out] = build([lane('AURORA', TODAY)], { nights: [auroraNight] });
    expect(out.nightDoor).toStrictEqual({ date: TODAY, layer: 'AURORA' });
    expect(out.note).toBe('Best: Portland Boathouse, Maybe');
  });

  it('says Standout for an aurora 5', () => {
    const [out] = build([lane('AURORA', TODAY)], {
      nights: [night(TODAY, { aurora: scored(best('A', 5)) })],
    });
    expect(out.note).toBe('Best: A, Standout');
  });

  it.each([
    ['nothing held', { nights: null }],
    ['not scored', { nights: [night(TODAY, { aurora: { scored: false, best: null } })] }],
    ['scored with no best', { nights: [night(TODAY, { aurora: scored(null) })] }],
    ['no aurora block, as for a Lite reader', { nights: [night(TODAY)] }],
  ])('prints no second line when %s, and still opens', (_, args) => {
    const [out] = build([lane('AURORA', TODAY)], args);
    expect(out.note).toBeNull();
    expect(out.nightDoor).toStrictEqual({ date: TODAY, layer: 'AURORA' });
  });
});

describe('meteors', () => {
  const meteors = lane('METEOR', SUNDAY, { detail: '~80 at peak', showerName: 'Quadrantids' });

  it('is titled for the shower, says the best dark-sky place and opens Dark sky on its date', () => {
    const [out] = build([meteors], { nights: [night(SUNDAY)] });
    expect(out.name).toBe('Quadrantids');
    expect(out.detail).toBe('~80 at peak');
    expect(out.note).toBe('Best: Copt Hill, Worth\u00a0it');
    expect(out.nightDoor).toStrictEqual({ date: SUNDAY, layer: 'ASTRO' });
  });

  it('keeps the verdict words on one line with a no-break space, and leaves the place name free to wrap', () => {
    const [out] = build([meteors], { nights: [night(SUNDAY, { darkSky: scored(best('Simonside Ridge', 4)) })] });
    expect(out.note.split(', ')).toStrictEqual(['Best: Simonside Ridge', 'Worth\u00a0it']);
  });

  it('keeps the topic name with no served shower name', () => {
    const [out] = build([lane('METEOR', SUNDAY)], { nights: [night(SUNDAY)] });
    expect(out.name).toBe('METEOR');
  });

  it.each([
    ['nothing held', { nights: null }, null],
    ['not scored', { nights: [night(SUNDAY, { darkSky: { scored: false, best: null } })] }, 'Not scored yet'],
    ['scored with no best', { nights: [night(SUNDAY, { darkSky: scored(null) })] }, null],
    ['beyond the served nights', { nights: [night(TODAY)] }, null],
  ])('with %s the second line is %s', (_, args, note) => {
    const [out] = build([meteors], args);
    expect(out.note).toBe(note);
    expect(out.nightDoor).not.toBeNull();
  });

  it('has no door without a Map', () => {
    const [out] = build([meteors], { hasDoor: false });
    expect(out.nightDoor).toBeNull();
  });
});

describe('the drive tier', () => {
  const tiered = night(TODAY, {
    darkSky: scored(best('Far', 5), { 45: { best: best('Near', 4) }, 90: { best: null, verdict: null } }),
  });

  it.each([[45, 'Best: Near, Worth\u00a0it'], [null, 'Best: Far, Worth\u00a0it'], [150, 'Best: Far, Worth\u00a0it']])(
    'tier %s reads %s', (tierMinutes, note) => {
      const [out] = build([lane('METEOR', TODAY)], { nights: [tiered], tierMinutes });
      expect(out.note).toBe(note);
    },
  );

  it('prints no place for a tier with no best, and makes no dark-sky card from the top level', () => {
    const out = build([lane('METEOR', TODAY)], {
      nights: [tiered], tierMinutes: 90, interests: { darkSkyNights: true },
    });
    expect(out).toHaveLength(1);
    expect(out[0].note).toBeNull();
  });
});

describe('the dark-sky card', () => {
  const dark = { darkSkyNights: true };
  const cards = (args) => build([], { interests: dark, ...args }).filter((l) => l.type === 'DARK_SKY');

  it('is drawn only for a night whose best is rated 4 or 5, and opens Dark sky on it', () => {
    const out = cards({
      nights: [
        night(TODAY, { darkSky: scored(best('A', 3)) }),
        night('2027-01-01', { darkSky: scored(best('Blackhall Rocks', 4)) }),
        night('2027-01-02', { darkSky: scored(best('C', 5)) }),
        night(SUNDAY, { darkSky: { scored: false, best: null } }),
      ],
    });
    expect(out.map((c) => c.topicDate)).toEqual(['2027-01-01', '2027-01-02']);
    expect(out[0]).toMatchObject({
      name: 'Dark sky', detail: 'Worth it', note: 'Best: Blackhall Rocks, Worth\u00a0it', night: true, startCol: 2,
      endCol: 2, dates: ['2027-01-01'], nightDoor: { date: '2027-01-01', layer: 'ASTRO' },
    });
    // An astro 5 is Worth it, never Standout.
    expect(out[1].note).toBe('Best: C, Worth\u00a0it');
  });

  it('comes after the served lanes', () => {
    const out = build([lane('NLC', TODAY)], { interests: dark, nights: [night(TODAY)] });
    expect(out.map((l) => l.type)).toEqual(['NLC', 'DARK_SKY']);
  });

  it.each([
    ['event-only readers', { interests: { darkSkyNights: false }, nights: [night(TODAY)] }],
    ['no interests', { interests: null, nights: [night(TODAY)] }],
    ['nothing held', { nights: null }],
    ['travel days', { nights: [night(TODAY)], columns: [{ date: TODAY, live: false }] }],
    ['past columns', { nights: [night('2026-12-30')], columns: [{ date: '2026-12-30', live: true }] }],
  ])('is not drawn for %s', (_, args) => {
    expect(cards(args)).toEqual([]);
  });
});

it('leaves every other lane as it was, NLC, supermoon and lunar eclipse included', () => {
  const lanes = ['NLC', 'SUPERMOON', 'LUNAR_ECLIPSE', 'MIST'].map((t) => lane(t, TODAY));
  expect(build(lanes, { nights: [night(TODAY)] })).toBe(lanes);
});
