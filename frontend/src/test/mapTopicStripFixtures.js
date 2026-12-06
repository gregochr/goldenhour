/** Hand-built `fourDayGrid`-shaped fixtures for the topic strip's part tests. */
export const STRIP_DAYS = [
  { date: '2026-12-10', dow: 'Thursday', dayNum: '10', today: true },
  { date: '2026-12-11', dow: 'Friday', dayNum: '11', today: false },
  { date: '2026-12-12', dow: 'Saturday', dayNum: '12', today: false },
  { date: '2026-12-13', dow: 'Sunday', dayNum: '13', today: false },
];

const FALSES = [false, false, false, false, false, false, false, false];
const onAt = (...cols) => FALSES.map((_, c) => cols.includes(c));

export const KING = {
  type: 'KING_TIDE',
  name: 'King tide',
  glyph: '☾',
  colour: '#112233',
  on: onAt(0, 3),
  bars: [{ start: 0, end: 0 }, { start: 3, end: 3 }],
  marks: [{ column: 3, align: 'HW', spoken: 'high water on the light Friday sunset' }],
  sub: { dow: 'Tuesday', range: '4.9 m' },
};

export const AURORA = {
  type: 'AURORA',
  name: 'Aurora',
  glyph: '★',
  colour: '#445566',
  on: onAt(5),
  bars: [{ start: 5, end: 5 }],
};

export const BIG_SEAS = {
  type: 'BIG_SEAS',
  name: 'Big seas',
  glyph: null,
  colour: '#8FC0C7',
  bigSeas: true,
  on: onAt(2, 3),
  bars: [{ start: 2, end: 3 }],
};

export const HW_TICKS = [
  {
    date: '2026-12-11', day: 1, percent: 40, time: '12:40', dow: 'Fri', row: { id: 'hw-fri' }, current: false,
  },
  {
    date: '2026-12-12', day: 2, percent: 60, time: '13:10', dow: 'Sat', row: { id: 'hw-sat' }, current: true,
  },
];

/** Columns 2 to 7 can be opened; Thursday's two are past. Friday's sunset (3) is the current window. */
export function stripGrid(over = {}) {
  return {
    days: STRIP_DAYS,
    columns: Array.from({ length: 8 }, (_, c) => ({
      index: c,
      date: STRIP_DAYS[Math.floor(c / 2)].date,
      eventType: c % 2 === 0 ? 'SUNRISE' : 'SUNSET',
      row: { id: `row-${c}` },
      interactive: c >= 2,
      current: c === 3,
    })),
    currentColumn: 3,
    currentSolar: true,
    rows: [KING, AURORA],
    ...over,
  };
}
