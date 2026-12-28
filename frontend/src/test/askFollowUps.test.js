import { describe, it, expect } from 'vitest';
import { followUps, MAX_FOLLOW_UPS } from '../utils/askFollowUps.js';

/**
 * The follow-ups under an answer (ask-follow-ups-plan.md A1 to A9): every row of the table, each exclusion, and the
 * fallback to an earlier exchange, with the clock passed in. 2026-10-05 is a Monday, so Saturday is the 10th.
 */

/** 10:00 in the UK on Monday 5 October 2026. */
const NOW = new Date('2026-10-05T09:00:00Z');
const BAMBURGH = 1;
const HAUXLEY = 2;
const ALNMOUTH = 3;
const SAT = '2026-10-10';
const SUN = '2026-10-11';

const slot = (locationId, locationName, date, over = {}) => ({
  locationId, locationName, solarEventTime: `${date}T06:00:00`, claudeRating: 4, ...over,
});
const summary = (targetType, slots) => ({
  targetType, regions: [{ regionName: 'Northumberland', slots }], unregioned: [],
});
/** A day with a sunrise holding the given places. */
const day = (date, slots) => ({
  date,
  eventSummaries: [summary('SUNRISE', slots), summary('SUNSET', slots.map((s) => ({ ...s, solarEventTime: `${date}T17:00:00` })))],
});
const places = (date, over = {}) => [
  slot(BAMBURGH, 'Bamburgh', date, over), slot(HAUXLEY, 'Low Hauxley', date), slot(ALNMOUTH, 'Alnmouth', date),
];
const DAYS = [day(SAT, places(SAT)), day(SUN, places(SUN))];
const UPCOMING = [{ date: SAT, targetType: 'SUNRISE' }, { date: SUN, targetType: 'SUNRISE' }];

const pick = (rank, locationId, over = {}) => ({
  rank, locationId, date: SAT, targetType: 'SUNRISE', windowId: `${SAT}_sunrise`, ...over,
});
const facts = (over = {}) => ({
  answerPicks: [pick(1, BAMBURGH), pick(2, HAUXLEY)],
  days: DAYS,
  upcomingEvents: UPCOMING,
  homePlace: 'Newcastle',
  now: NOW,
  ...over,
});
const found = (over) => followUps(facts(over));
const offers = (over) => found(over)?.offers ?? null;
const kinds = (over) => offers(over)?.map((o) => o.kind) ?? null;
/** A pick as a follow-up button carries it. */
const carried = (locationId, date = SAT) => ({ locationId, windowId: `${date}_sunrise` });

const WHY = "Why is Bamburgh rated Worth it for Saturday's sunrise?";
const COMPARE = "Which is better for Saturday's sunrise, Bamburgh or Low Hauxley?";
const DAY = "Is Bamburgh better for Sunday's sunrise than Saturday's sunrise?";
const CLOSER = "Where is best near home for Saturday's sunrise?";
const SATURDAY = { windowId: `${SAT}_sunrise`, windowLabel: 'Sat 10 sunrise' };

describe('the table', () => {
  it('words the first three that apply, in order, each with its window', () => {
    expect(offers()).toEqual([
      { kind: 'why', label: 'Why Bamburgh?', question: WHY, ...SATURDAY },
      { kind: 'compare', label: 'Bamburgh or Low Hauxley?', question: COMPARE, ...SATURDAY },
      { kind: 'day', label: 'Sunday instead?', question: DAY, windowId: null, windowLabel: null },
    ]);
    expect(MAX_FOLLOW_UPS).toBe(3);
  });

  it('gives "Best near home?" when one above it does not apply', () => {
    expect(offers({ answerPicks: [pick(1, BAMBURGH)] }).at(-1)).toEqual({
      kind: 'near', label: 'Best near home on Saturday?', question: CLOSER, ...SATURDAY,
    });
  });

  it('names tomorrow as tomorrow, never as its weekday', () => {
    const days = [day('2026-10-05', places('2026-10-05', { solarEventTime: '2026-10-05T17:00:00' })),
      day('2026-10-06', places('2026-10-06'))];
    const out = offers({
      days,
      upcomingEvents: [{ date: '2026-10-05', targetType: 'SUNRISE' }, { date: '2026-10-06', targetType: 'SUNRISE' }],
      answerPicks: [pick(1, BAMBURGH, { date: '2026-10-05', windowId: '2026-10-05_sunrise' })],
    });
    expect(out.find((o) => o.kind === 'day')).toMatchObject({
      label: 'Tomorrow instead?',
      question: "Is Bamburgh better for tomorrow's sunrise than this morning's sunrise?",
    });
  });

  it('has no "Why" for a subject with no rating', () => {
    const days = [day(SAT, places(SAT, { claudeRating: null })), DAYS[1]];
    expect(kinds({ days })).toEqual(['compare', 'day', 'near']);
  });

  it.each([
    ['no other pick', [pick(1, BAMBURGH)]],
    ['the other pick is for another window', [pick(1, BAMBURGH), pick(2, HAUXLEY, { date: SUN })]],
    ['the other pick is the same place', [pick(1, BAMBURGH), pick(2, BAMBURGH)]],
    ['the other pick is the same day\'s sunset', [pick(1, BAMBURGH), pick(2, HAUXLEY, { targetType: 'SUNSET' })]],
  ])('has no comparison when %s', (_name, answerPicks) => {
    expect(kinds({ answerPicks })).toEqual(['why', 'day', 'near']);
  });

  it.each([
    ['the next day is not drawn', { upcomingEvents: [UPCOMING[0]] }],
    ['the next day is a travel day', { travelDayDates: new Set([SUN]) }],
    ['the place has no slot in it', { days: [DAYS[0], day(SUN, [slot(HAUXLEY, 'Low Hauxley', SUN)])] }],
    ['the place has no rating in it', { days: [DAYS[0], day(SUN, places(SUN, { claudeRating: null }))] }],
    ['the next day\'s window has passed', {
      days: [DAYS[0], day(SUN, places(SUN, { solarEventTime: '2026-10-01T06:00:00' }))],
    }],
    ['the next day lacks the event', { days: [DAYS[0], { date: SUN, eventSummaries: [] }] }],
  ])('has no "instead" when %s', (_name, over) => {
    expect(kinds(over)).toEqual(['why', 'compare', 'near']);
  });

  it.each([['none set', null], ['blank', '  ']])('has no "Best near home?" with home %s', (_name, homePlace) => {
    expect(kinds({ homePlace, answerPicks: [pick(1, BAMBURGH)] })).toEqual(['why', 'day']);
  });
});

describe('the home follow-up names its day', () => {
  const on = (date, targetType, now) => {
    const at = `${date}T${targetType === 'SUNRISE' ? '06:00:00' : '17:00:00'}`;
    const days = [{ date, eventSummaries: [summary(targetType, [slot(BAMBURGH, 'Bamburgh', date, { solarEventTime: at })])] }];
    return offers({
      days, now, upcomingEvents: [], answerPicks: [pick(1, BAMBURGH, { date, targetType })],
    }).at(-1).label;
  };

  it.each([
    ['tomorrow', '2026-10-06', 'SUNRISE', 'Best near home tomorrow?'],
    ['this morning', '2026-10-05', 'SUNRISE', 'Best near home this morning?'],
    ['this evening', '2026-10-05', 'SUNSET', 'Best near home this evening?'],
    ['a weekday', '2026-10-06', 'SUNSET', 'Best near home tomorrow?'],
    ['two days out', '2026-10-07', 'SUNSET', 'Best near home on Wednesday?'],
  ])('%s', (_name, date, targetType, label) => {
    expect(on(date, targetType, new Date('2026-10-05T01:00:00Z'))).toBe(label);
  });
});

describe('the subject', () => {
  it('is the highlighted pick when there is one', () => {
    expect(offers({ selectedPick: 2 })[0].question).toBe("Why is Low Hauxley rated Worth it for Saturday's sunrise?");
  });

  it('falls back to the first eligible pick when the highlighted one cannot be a subject', () => {
    const answerPicks = [pick(1, BAMBURGH), pick(2, HAUXLEY, { targetType: 'ASTRO', windowId: `${SAT}_astro` })];
    expect(offers({ answerPicks, selectedPick: 2 })[0].question).toBe(WHY);
  });

  it.each([
    ['a night pick', { answerPicks: [pick(1, BAMBURGH, { targetType: 'ASTRO', windowId: `${SAT}_astro` })] }],
    ['a pick whose slot left the briefing', { answerPicks: [pick(1, 99)] }],
    ['a passed window', { now: new Date('2026-10-10T08:00:00Z') }],
    ['a travel day', { travelDayDates: new Set([SAT]) }],
    ['no briefing', { days: undefined }],
  ])('is never %s', (_name, over) => {
    expect(offers(over)).toBeNull();
  });

  it('is kept until the window has passed by the afterglow', () => {
    // The fixture's sunrise is 06:00 UTC, so it passes at 06:30.
    expect(kinds({ now: new Date('2026-10-10T06:29:00Z') })).not.toBeNull();
    expect(kinds({ now: new Date('2026-10-10T06:31:00Z') })).toBeNull();
  });

  it('is never taken from the carried picks while the answer has picks of its own', () => {
    expect(offers({ answerPicks: [pick(1, 99)], offeredFrom: [carried(HAUXLEY)] })).toBeNull();
    const night = pick(1, BAMBURGH, { targetType: 'ASTRO', windowId: `${SAT}_astro` });
    expect(offers({ answerPicks: [night], offeredFrom: [carried(HAUXLEY)] })).toBeNull();
  });

  it('comes from the picks a follow-up carried when its answer has no pick, the first of them first', () => {
    const out = offers({ answerPicks: [], offeredFrom: [carried(HAUXLEY), carried(BAMBURGH)] });
    expect(out[0].question).toBe("Why is Low Hauxley rated Worth it for Saturday's sunrise?");
    expect(out[1].question).toBe("Which is better for Saturday's sunrise, Low Hauxley or Bamburgh?");
  });

  it('is none for a typed question whose answer has no pick', () => {
    expect(offers({ answerPicks: [] })).toBeNull();
    expect(offers({ answerPicks: undefined })).toBeNull();
    expect(offers({ answerPicks: [], offeredFrom: [carried(99)] })).toBeNull();
  });

  it('carries the cards it offers from, the subject first', () => {
    expect(found({ selectedPick: 2 }).offeredFrom).toEqual([carried(HAUXLEY), carried(BAMBURGH)]);
    expect(found().offeredFrom).toEqual([carried(BAMBURGH), carried(HAUXLEY)]);
  });

  it('is named for the heading with its window, and says when that passes', () => {
    expect(found()).toMatchObject({
      subject: { name: 'Bamburgh', about: "Saturday's sunrise" },
      // 06:00 UTC and the 30-minute afterglow.
      expiresAt: Date.parse('2026-10-10T06:30:00Z'),
    });
    const untimed = [day(SAT, places(SAT, { solarEventTime: undefined }).map((s) => ({ ...s, solarEventTime: undefined })))];
    expect(found({ days: untimed }).expiresAt).toBeNull();
  });

  it('is never offered while an admin is viewing a past instant', () => {
    expect(found({ rewound: true })).toBeNull();
  });
});

describe('what is left out', () => {
  it('a question already asked, and the next one moves up', () => {
    expect(kinds({ asked: new Set([WHY]) })).toEqual(['compare', 'day', 'near']);
  });

  it.each([
    ['the answer\'s own order', {}],
    ['the picks the other way round', { answerPicks: [pick(1, HAUXLEY), pick(2, BAMBURGH)] }],
    ['the second pick highlighted', { selectedPick: 2 }],
  ])('a comparison already asked in either order, with %s', (_name, over) => {
    expect(kinds({ asked: new Set([COMPARE]), ...over })).not.toContain('compare');
  });

  it('a pick dated before today, even where its slot\'s time is still to come', () => {
    const late = [day('2026-10-04', [slot(BAMBURGH, 'Bamburgh', '2026-10-04', { solarEventTime: '2026-10-09T06:00:00' })])];
    expect(offers({ days: late, answerPicks: [pick(1, BAMBURGH, { date: '2026-10-04' })] })).toBeNull();
  });

  it('every follow-up when all were asked: an empty list, not the opening row', () => {
    expect(offers({ asked: new Set([WHY, COMPARE, DAY, CLOSER]) })).toEqual([]);
  });

  it('a sentence naming a place the server refuses', () => {
    const days = [day(SAT, [...places(SAT).slice(0, 1), slot(HAUXLEY, 'Low Hauxley #2', SAT)]), DAYS[1]];
    expect(kinds({ days })).toEqual(['why', 'day', 'near']);
  });

  it('a sentence over 200 code points', () => {
    // "Why is " + name + " rated Worth it for Saturday's sunrise?" is 46 + name.
    const long = (n) => [day(SAT, [slot(BAMBURGH, 'a'.repeat(n), SAT)]), DAYS[1]];
    expect(kinds({ days: long(154), answerPicks: [pick(1, BAMBURGH)] })).toContain('why');
    expect(kinds({ days: long(155), answerPicks: [pick(1, BAMBURGH)] })).not.toContain('why');
  });
});

describe('defaults', () => {
  it('reads the app clock and no facts when given only picks and days', () => {
    // Long past for a real clock, so nothing is a subject.
    expect(followUps({ answerPicks: [pick(1, BAMBURGH)], days: [day('2000-01-01', places('2000-01-01'))] }))
      .toBeNull();
    expect(followUps({})).toBeNull();
  });
});

describe('the why question says the rating as Ask answers it (verdict-words-plan.md)', () => {
  it.each([
    [5, 'Worth it (Standout)'], [4, 'Worth it'], [3, 'Maybe'], [2, 'Poor'], [1, 'Poor'],
  ])('a %i reads "%s"', (rating, said) => {
    const days = [day(SAT, [slot(BAMBURGH, 'Bamburgh', SAT, { claudeRating: rating })]), DAYS[1]];
    const why = offers({ days, answerPicks: [pick(1, BAMBURGH)] }).find((o) => o.kind === 'why');
    expect(why.question).toBe(`Why is Bamburgh rated ${said} for Saturday's sunrise?`);
  });
});
