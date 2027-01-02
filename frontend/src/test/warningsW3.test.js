/**
 * The W3 display helpers in {@code utils/warnings.js} (weather-warnings-plan.md W3): which warnings belong to a
 * window card, the This week warning lanes, the Met Office impact matrix and the text built from served values.
 *
 * <p>What breaks if these fail: a warning lands on a window it does not cover (or misses one it does), a withdrawn
 * warning lingers on a card after the poll dropped it, the lanes stack in the wrong order or overlap, the matrix
 * disagrees with the Met Office grid or with a served level, or an invented word (medium, minor) reaches a reader.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  MATRIX_COLOURS, MATRIX_GRID, buildWarningLanes, cardMarker, matrixCell, matrixText, matrixValue, orderWarnings,
  validityShort, validityText, warningsForCard,
} from '../utils/warnings.js';
import { warning } from './warningsFixture.js';

const card = (key, over = {}) => ({
  key,
  date: key.slice(0, 10),
  eventIso: `${key.slice(0, 10)}T19:00:00`,
  warningIds: [],
  placeIds: [7, 8],
  away: false,
  ...over,
});
const served = (warnings) => ({ enabled: true, warnings });
const W = (id, over = {}) => warning({
  warningId: id, locationIds: [7], validFrom: '2026-08-14T00:00:00Z', validTo: '2026-08-20T00:00:00Z', ...over,
});

describe('warningsForCard', () => {
  it('matches a warning covering one of the card\'s own places inside its validity', () => {
    expect(warningsForCard(served([W('a')]), card('2026-08-14:SUNSET')).map((w) => w.warningId)).toEqual(['a']);
  });

  it('drops a warning that covers none of the card\'s places and is not named', () => {
    expect(warningsForCard(served([W('a', { locationIds: [99] })]), card('2026-08-14:SUNSET'))).toEqual([]);
  });

  it('takes a warning the server named on the window even when no place id matches', () => {
    const c = card('2026-08-14:SUNSET', { warningIds: ['a'], placeIds: [] });
    expect(warningsForCard(served([W('a', { locationIds: [99] })]), c)).toHaveLength(1);
  });

  it('drops a named warning once the polled list no longer holds it (withdrawn)', () => {
    const c = card('2026-08-14:SUNSET', { warningIds: ['gone'] });
    expect(warningsForCard(served([]), c)).toEqual([]);
  });

  it('respects the validity span at the window\'s own instant', () => {
    const before = W('a', { validFrom: '2026-08-14T20:00:00Z' });
    const after = W('b', { validTo: '2026-08-14T18:00:00Z' });
    expect(warningsForCard(served([before, after]), card('2026-08-14:SUNSET'))).toEqual([]);
  });

  it('with no event instant trusts only the served names', () => {
    const c = card('2026-08-14:SUNSET', { eventIso: null, warningIds: ['a'] });
    expect(warningsForCard(served([W('a'), W('b')]), c).map((w) => w.warningId)).toEqual(['a']);
  });

  it('falls back to the ids of allSpots when the card carries no placeIds', () => {
    const c = card('2026-08-14:SUNSET', { placeIds: undefined, allSpots: [{ locationId: 7 }, { locationId: null }, null] });
    expect(warningsForCard(served([W('a')]), c)).toHaveLength(1);
    expect(warningsForCard(served([W('a')]), { ...c, allSpots: undefined })).toEqual([]);
  });

  it('answers nothing for an away card, no card, no list or an unlabelled warning', () => {
    expect(warningsForCard(served([W('a')]), card('2026-08-14:SUNSET', { away: true }))).toEqual([]);
    expect(warningsForCard(served([W('a')]), null)).toEqual([]);
    expect(warningsForCard(null, card('2026-08-14:SUNSET'))).toEqual([]);
    expect(warningsForCard(served([]), card('2026-08-14:SUNSET'))).toEqual([]);
    expect(warningsForCard(served([W('a', { level: '' })]), card('2026-08-14:SUNSET'))).toEqual([]);
  });

  it('orders by the style guide: level, then impact, then likelihood', () => {
    const list = [W('y', { level: 'YELLOW' }), W('r', { level: 'RED' }), W('a2', { level: 'AMBER', impact: 2 }),
      W('a3', { level: 'AMBER', impact: 3 })];
    expect(warningsForCard(served(list), card('2026-08-14:SUNSET')).map((w) => w.warningId))
      .toEqual(['r', 'a3', 'a2', 'y']);
  });
});

describe('buildWarningLanes', () => {
  const day = (date, am, pm) => ({ date, am, pm });
  const days = [
    day('2026-08-14', null, card('2026-08-14:SUNSET')),
    day('2026-08-15', card('2026-08-15:SUNRISE'), card('2026-08-15:SUNSET')),
    day('2026-08-16', card('2026-08-16:SUNRISE', { away: true }), null),
    day('2026-08-17', card('2026-08-17:SUNRISE'), null),
  ];
  const lanesFor = (map) => buildWarningLanes(days, (c) => map[c.key] ?? []);

  it('makes one lane over consecutive columns and records the first card it applies to', () => {
    const w = W('a');
    const lanes = lanesFor({ '2026-08-14:SUNSET': [w], '2026-08-15:SUNRISE': [w], '2026-08-15:SUNSET': [w] });
    expect(lanes).toHaveLength(1);
    expect(lanes[0]).toMatchObject({
      startCol: 1, endCol: 2, row: 1, dates: ['2026-08-14', '2026-08-15'], firstCardKey: '2026-08-14:SUNSET',
    });
  });

  it('splits a run at a column the warning does not touch', () => {
    const w = W('a');
    const lanes = lanesFor({ '2026-08-14:SUNSET': [w], '2026-08-17:SUNRISE': [w] });
    expect(lanes.map((l) => [l.startCol, l.endCol])).toEqual([[1, 1], [4, 4]]);
    expect(new Set(lanes.map((l) => l.key)).size).toBe(2);
  });

  it('never matches an away card, so a travel column breaks the run', () => {
    const w = W('a');
    const lanes = lanesFor({ '2026-08-15:SUNSET': [w], '2026-08-16:SUNRISE': [w], '2026-08-17:SUNRISE': [w] });
    expect(lanes.map((l) => [l.startCol, l.endCol])).toEqual([[2, 2], [4, 4]]);
  });

  it('gives the most severe warning the top row even when a milder one spans more columns', () => {
    const red = W('r', { level: 'RED' });
    const yellow = W('y', { level: 'YELLOW' });
    const lanes = lanesFor({
      '2026-08-14:SUNSET': [yellow], '2026-08-15:SUNRISE': [red, yellow], '2026-08-17:SUNRISE': [yellow],
    });
    const byId = Object.fromEntries(lanes.map((l) => [l.warning.warningId + l.startCol, l.row]));
    expect(byId.r2).toBe(1);
    expect(byId.y1).toBe(2);
    expect(byId.y4).toBe(1);
  });

  it('stacks overlapping warnings on separate rows and sorts lanes by row then column', () => {
    const lanes = lanesFor({ '2026-08-14:SUNSET': [W('a'), W('b', { level: 'AMBER' })] });
    expect(lanes.map((l) => l.warning.warningId)).toEqual(['b', 'a']);
    expect(lanes.map((l) => l.row)).toEqual([1, 2]);
  });

  it('never puts a less severe warning above a more severe one it shares a column with (Red, Amber, Yellow)', () => {
    const red = W('r', { level: 'RED' });
    const amber = W('a', { level: 'AMBER' });
    const yellow = W('y', { level: 'YELLOW' });
    // Red covers Saturday only, Amber Friday and Saturday, Yellow Friday only: Yellow shares Friday with Amber.
    const lanes = lanesFor({
      '2026-08-14:SUNSET': [amber, yellow],
      '2026-08-15:SUNRISE': [red, amber],
    });
    const rowOf = (id) => lanes.filter((l) => l.warning.warningId === id).map((l) => l.row);
    expect(lanes.map((l) => `${l.warning.warningId}${l.startCol}-${l.endCol}:${l.row}`).sort()).toEqual(
      ['a1-2:2', 'r2-2:1', 'y1-1:3'].sort(),
    );
    expect(rowOf('r')).toEqual([1]);
    // DOM order follows the rows, so Tab never runs a milder warning before a severer neighbour.
    expect(lanes.map((l) => l.row)).toEqual([...lanes.map((l) => l.row)].sort((a, b) => a - b));
  });

  it('is empty with no warnings', () => {
    expect(lanesFor({})).toEqual([]);
  });
});

describe('the Met Office impact matrix', () => {
  it('is the page 9 grid: likelihood 4 at the top, impact 1 on the left', () => {
    expect(MATRIX_GRID).toEqual([
      ['green', 'yellow', 'amber', 'red'],
      ['green', 'yellow', 'amber', 'amber'],
      ['green', 'green', 'yellow', 'amber'],
      ['green', 'green', 'yellow', 'yellow'],
    ]);
    expect(MATRIX_COLOURS).toEqual({ green: '#c4e90c', yellow: '#ffe923', amber: '#ff9900', red: '#ca0a37' });
  });

  it('reads a cell by likelihood and impact', () => {
    expect(matrixCell(3, 2)).toBe('yellow');
    expect(matrixCell(4, 4)).toBe('red');
    expect(matrixCell(1, 1)).toBe('green');
    expect(matrixCell(3, 3)).toBe('amber');
    expect(matrixCell(0, 2)).toBeNull();
    expect(matrixCell(2, 5)).toBeNull();
    expect(matrixCell(null, 2)).toBeNull();
  });

  it('accepts only integers from 1 to 4', () => {
    expect([1, 4].map(matrixValue)).toEqual([1, 4]);
    expect([0, 5, 2.5, '3', null, undefined].map(matrixValue)).toEqual([null, null, null, null, null, null]);
  });

  it('words the cell as numbers only, never medium or minor', () => {
    expect(matrixText(3, 2)).toBe('Likelihood 3 of 4, impact 2 of 4');
    expect(matrixText(3, null)).toBeNull();
    expect(matrixText(9, 2)).toBeNull();
    for (let l = 1; l <= 4; l += 1) {
      for (let i = 1; i <= 4; i += 1) expect(matrixText(l, i)).not.toMatch(/low|medium|high|minor|major|severe/i);
    }
  });

  it('agrees with the served level of the recorded real feed (the synthetic fixtures are hand-made and are not evidence)', () => {
    const root = resolve(__dirname, '../../../backend/src/test/resources/warnings');
    const files = ['real/updated-1.json', 'real/issued.json'];
    const checked = [];
    files.forEach((file) => {
      const doc = JSON.parse(readFileSync(resolve(root, file), 'utf8'));
      (doc.features ?? []).forEach((feature) => {
        const p = feature.properties ?? {};
        if (!['YELLOW', 'AMBER', 'RED'].includes(p.warningLevel)) return;
        const cell = matrixCell(p.warningLikelihood, p.warningImpact);
        if (cell == null) return;
        checked.push(`${file}:${p.warningId}`);
        expect(cell.toUpperCase(), `${file} ${p.warningId}`).toBe(p.warningLevel);
      });
    });
    // The real recorded warning is in the set (likelihood 3, impact 2, Yellow).
    expect(checked.some((c) => c.startsWith('real/updated-1.json'))).toBe(true);
  });
});

describe('text built from served values', () => {
  it('prints validity in UK time', () => {
    const text = validityText({ validFrom: '2026-08-14T11:00:00Z', validTo: '2026-08-15T07:30:00Z' });
    expect(text).toBe('Valid Fri 14 Aug, 12:00 to Sat 15 Aug, 08:30 (UK time)');
    expect(validityText({ validFrom: null, validTo: '2026-08-15T07:30:00Z' })).toBeNull();
    expect(validityText({ validFrom: 'x', validTo: 'y' })).toBeNull();
    expect(validityText(null)).toBeNull();
  });

  it('prints a short validity: once for one UK day, both days otherwise', () => {
    // BST, same UK day
    expect(validityShort({ validFrom: '2026-08-14T03:00:00Z', validTo: '2026-08-14T13:00:00Z' }))
      .toBe('Fri 14 Aug, 04:00\u201314:00');
    // GMT, same UK day (offset zero)
    expect(validityShort({ validFrom: '2026-11-27T04:00:00Z', validTo: '2026-11-27T14:00:00Z' }))
      .toBe('Fri 27 Nov, 04:00\u201314:00');
    // 23:30Z in summer is 00:30 the next UK day, so these are two UK days
    expect(validityShort({ validFrom: '2026-08-14T22:00:00Z', validTo: '2026-08-14T22:59:00Z' }))
      .toBe('Fri 14 Aug, 23:00\u201323:59');
    expect(validityShort({ validFrom: '2026-08-14T10:00:00Z', validTo: '2026-08-14T23:30:00Z' }))
      .toBe('Fri 14 Aug, 11:00 \u2013 Sat 15 Aug, 00:30');
    // different days
    expect(validityShort({ validFrom: '2026-11-27T04:00:00Z', validTo: '2026-11-28T09:00:00Z' }))
      .toBe('Fri 27 Nov, 04:00 \u2013 Sat 28 Nov, 09:00');
    expect(validityShort({ validFrom: null, validTo: '2026-08-15T07:30:00Z' })).toBeNull();
    expect(validityShort({ validFrom: '2026-08-15T07:30:00Z', validTo: undefined })).toBeNull();
    expect(validityShort({ validFrom: 'x', validTo: 'y' })).toBeNull();
    expect(validityShort(null)).toBeNull();
  });

  it('builds the card marker from the most severe warning, with a count and every name', () => {
    const marker = cardMarker([W('r', { level: 'RED', weatherTypes: ['RAIN'], updated: true }), W('y')]);
    expect(marker).toEqual({
      text: 'Warning: rain',
      count: '+1',
      name: 'Red warning of rain, updated; Yellow warning of wind',
      level: 'RED',
    });
    expect(cardMarker([W('y')])).toMatchObject({ text: 'Warning: wind', count: null });
    expect(cardMarker([W('t', { weatherTypes: [] })]).text).toBe('Warning');
    expect(cardMarker([])).toBeNull();
    expect(cardMarker(null)).toBeNull();
    expect(cardMarker([W('x', { level: '' })])).toBeNull();
  });
});

describe('warningsForCard: which places and instants count', () => {
  it('reads the card\'s place ids as numbers, so a string id still matches', () => {
    expect(warningsForCard(served([W('a')]), card('2026-08-14:SUNSET', { placeIds: ['7'] })).map((w) => w.warningId))
      .toEqual(['a']);
  });

  it('ignores a card place with no id, even where a warning names place 0', () => {
    expect(warningsForCard(served([W('a', { locationIds: [0] })]), card('2026-08-14:SUNSET', { placeIds: [null] })))
      .toEqual([]);
  });

  it('matches a warning covering several places when only one of them is the card\'s', () => {
    expect(warningsForCard(served([W('a', { locationIds: [7, 99] })]), card('2026-08-14:SUNSET')).map((w) => w.warningId))
      .toEqual(['a']);
  });

  it('counts the instant a warning starts and the instant it ends as inside it', () => {
    const w = W('a', { validFrom: '2026-08-14T19:00:00Z', validTo: '2026-08-14T21:00:00Z' });
    expect(warningsForCard(served([w]), card('2026-08-14:SUNSET', { eventIso: '2026-08-14T19:00:00' }))).toHaveLength(1);
    expect(warningsForCard(served([w]), card('2026-08-14:SUNSET', { eventIso: '2026-08-14T21:00:00' }))).toHaveLength(1);
    expect(warningsForCard(served([w]), card('2026-08-14:SUNSET', { eventIso: '2026-08-14T21:00:01' }))).toEqual([]);
    expect(warningsForCard(served([w]), card('2026-08-14:SUNSET', { eventIso: '2026-08-14T18:59:59' }))).toEqual([]);
  });

  it('matches by place alone when the card names no warnings', () => {
    const { warningIds, ...bare } = card('2026-08-14:SUNSET');
    expect(warningIds).toEqual([]);
    expect(warningsForCard(served([W('a')]), bare).map((w) => w.warningId)).toEqual(['a']);
  });
});

describe('buildWarningLanes: rows and order', () => {
  const day = (date, am, pm) => ({ date, am, pm });
  const days = ['14', '15', '16', '17', '18'].map((d) => day(
    `2026-08-${d}`, card(`2026-08-${d}:SUNRISE`), card(`2026-08-${d}:SUNSET`),
  ));
  const lanesFor = (byWarning) => buildWarningLanes(days, (c) => Object.values(byWarning)
    .filter(({ cards }) => cards.includes(c.key)).map(({ w }) => w));

  it('keeps the first card of a day for a warning that applies to both its windows', () => {
    const w = W('a');
    const [lane] = lanesFor({ a: { w, cards: ['2026-08-15:SUNRISE', '2026-08-15:SUNSET'] } });
    expect(lane.firstCardKey).toBe('2026-08-15:SUNRISE');
  });

  it('lets warnings that never share a column sit in the same row', () => {
    const lanes = lanesFor({
      a: { w: W('a'), cards: ['2026-08-14:SUNSET', '2026-08-15:SUNRISE'] },
      b: { w: W('b'), cards: ['2026-08-17:SUNRISE'] },
    });
    expect(lanes.map((l) => [l.warning.warningId, l.row])).toEqual([['a', 1], ['b', 1]]);
  });

  it('puts a less severe warning below the more severe one it shares a column with, and lists lanes by row then column', () => {
    const lanes = lanesFor({
      red: { w: W('red', { level: 'RED' }), cards: ['2026-08-16:SUNRISE', '2026-08-17:SUNRISE'] },
      amber: { w: W('amber', { level: 'AMBER' }), cards: ['2026-08-17:SUNSET', '2026-08-18:SUNRISE'] },
      yellow: { w: W('yellow', { level: 'YELLOW' }), cards: ['2026-08-14:SUNRISE'] },
    });
    expect(lanes.map((l) => [l.warning.warningId, l.row, l.startCol, l.endCol])).toEqual([
      ['yellow', 1, 1, 1],
      ['red', 1, 3, 4],
      ['amber', 2, 4, 5],
    ]);
  });

  it('lists lanes of one row left to right even when the more severe warning is further right', () => {
    const lanes = lanesFor({
      red: { w: W('red', { level: 'RED' }), cards: ['2026-08-18:SUNRISE'] },
      yellow: { w: W('yellow', { level: 'YELLOW' }), cards: ['2026-08-14:SUNRISE'] },
      amber: { w: W('amber', { level: 'AMBER' }), cards: ['2026-08-16:SUNRISE'] },
    });
    expect(lanes.map((l) => [l.warning.warningId, l.row, l.startCol])).toEqual([
      ['yellow', 1, 1],
      ['amber', 1, 3],
      ['red', 1, 5],
    ]);
  });
});

describe('cardMarker and validityShort at their edges', () => {
  it('leaves a warning with no printable level out of the full phrase', () => {
    const marker = cardMarker([warning(), warning({ warningId: 'w-x', level: '' })]);
    expect(marker.name).toBe('Yellow warning of wind');
    expect(marker.count).toBe('+1');
  });

  it('prints no validity for an instant that is not served text', () => {
    expect(validityShort({ validFrom: new Date('2026-08-14T03:00:00Z'), validTo: new Date('2026-08-14T13:00:00Z') }))
      .toBeNull();
  });
});

describe('buildWarningLanes: generated layouts', () => {
  const COLUMNS = 7;
  const LEVELS = ['RED', 'AMBER', 'YELLOW'];
  const makeDays = (count, awayAt) => Array.from({ length: count }, (_, i) => {
    const date = `2026-08-${String(10 + i).padStart(2, '0')}`;
    return {
      date,
      am: card(`${date}:SUNRISE`, { away: awayAt.has(`${i}:am`) }),
      pm: card(`${date}:SUNSET`, { away: awayAt.has(`${i}:pm`) }),
    };
  });

  /** A reproducible stream of integers in [0, n): a linear congruential generator, never Math.random. */
  const lcg = (seed) => {
    let state = seed >>> 0;
    return (n) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state / 4294967296) * n);
    };
  };

  const generate = (seed) => {
    const next = lcg(seed);
    const columns = 1 + next(COLUMNS);
    const away = new Set();
    for (let i = 0; i < columns; i += 1) {
      if (next(6) === 0) away.add(`${i}:${next(2) === 0 ? 'am' : 'pm'}`);
    }
    const days = makeDays(columns, away);
    const warnings = Array.from({ length: 1 + next(6) }, (_, i) => W(`w${i}`, {
      level: LEVELS[next(3)], impact: 1 + next(4), likelihood: 1 + next(4),
      validFrom: `2026-08-${String(10 + next(4)).padStart(2, '0')}T00:00:00Z`,
    }));
    const cardsOf = new Map();
    warnings.forEach((w) => {
      const keys = [];
      days.forEach((d) => [d.am, d.pm].forEach((c) => { if (next(10) < 4) keys.push(c.key); }));
      cardsOf.set(w.warningId, new Set(keys));
    });
    const lanes = buildWarningLanes(days, (c) => warnings.filter((w) => cardsOf.get(w.warningId).has(c.key)));
    return { lanes, warnings };
  };

  const CASES = Array.from({ length: 250 }, (_, i) => generate(i * 7919 + 13)).filter(({ lanes }) => lanes.length > 0);
  const overlaps = (a, b) => a.startCol <= b.endCol && b.startCol <= a.endCol;

  it('generates enough non-empty layouts, some with stacked rows, to mean something', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(150);
    expect(CASES.filter(({ lanes }) => Math.max(...lanes.map((l) => l.row)) >= 3).length).toBeGreaterThanOrEqual(10);
  });

  it('never puts two lanes of one row over a shared column', () => {
    CASES.forEach(({ lanes }) => {
      lanes.forEach((a, i) => lanes.slice(i + 1).forEach((b) => {
        if (a.row === b.row) expect(overlaps(a, b)).toBe(false);
      }));
    });
  });

  it('puts every lane strictly below each more severe (earlier placed) lane it shares a column with', () => {
    CASES.forEach(({ lanes, warnings }) => {
      const rank = new Map(orderWarnings(warnings).map((w, i) => [w.warningId, i]));
      const placed = [...lanes].sort((a, b) => rank.get(a.warning.warningId) - rank.get(b.warning.warningId)
        || a.startCol - b.startCol);
      placed.forEach((later, i) => placed.slice(0, i).forEach((earlier) => {
        if (overlaps(earlier, later)) expect(later.row).toBeGreaterThan(earlier.row);
      }));
    });
  });

  it('lists lanes by row, then start column', () => {
    CASES.forEach(({ lanes }) => {
      for (let i = 1; i < lanes.length; i += 1) {
        const [p, q] = [lanes[i - 1], lanes[i]];
        expect(p.row < q.row || (p.row === q.row && p.startCol <= q.startCol)).toBe(true);
      }
    });
  });

  it('uses dense rows: every row from 1 to the deepest holds a lane', () => {
    CASES.forEach(({ lanes }) => {
      const used = new Set(lanes.map((l) => l.row));
      for (let r = 1; r <= Math.max(...used); r += 1) expect(used.has(r)).toBe(true);
    });
  });

  it('pins a staircase: a lane never rises into a free row above a more severe lane it overlaps', () => {
    const days = makeDays(3, new Set());
    const cards = {
      red: ['2026-08-10:SUNRISE', '2026-08-11:SUNRISE'],
      amber: ['2026-08-11:SUNSET', '2026-08-12:SUNRISE'],
      yellow: ['2026-08-12:SUNSET'],
    };
    const ws = {
      red: W('red', { level: 'RED' }), amber: W('amber', { level: 'AMBER' }), yellow: W('yellow', { level: 'YELLOW' }),
    };
    const lanes = buildWarningLanes(days, (c) => Object.keys(cards).filter((k) => cards[k].includes(c.key))
      .map((k) => ws[k]));
    expect(lanes.map((l) => [l.warning.warningId, l.row, l.startCol, l.endCol])).toEqual([
      ['red', 1, 1, 2],
      ['amber', 2, 2, 3],
      ['yellow', 3, 3, 3],
    ]);
  });
});

describe('orderWarnings', () => {
  it('returns a new list, most severe first, with the holes left out', () => {
    const served = [warning({ warningId: 'y', level: 'YELLOW' }), null, warning({ warningId: 'r', level: 'RED' })];
    expect(orderWarnings(served).map((w) => w.warningId)).toEqual(['r', 'y']);
    expect(served[0].warningId).toBe('y');
  });
});
