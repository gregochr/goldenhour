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
const day = (date, slots) => ({ date, eventSummaries: [summary('SUNRISE', slots)] });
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
const offers = (over) => followUps(facts(over));
const kinds = (over) => offers(over)?.map((o) => o.kind) ?? null;

const WHY = "Why is Bamburgh rated 4★ for Saturday's sunrise?";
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

  it('gives "Closer to home?" when one above it does not apply', () => {
    expect(offers({ answerPicks: [pick(1, BAMBURGH)] }).at(-1)).toEqual({
      kind: 'closer', label: 'Closer to home?', question: CLOSER, ...SATURDAY,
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
    expect(kinds({ days })).toEqual(['compare', 'day', 'closer']);
  });

  it.each([
    ['no other pick', [pick(1, BAMBURGH)]],
    ['the other pick is for another window', [pick(1, BAMBURGH), pick(2, HAUXLEY, { date: SUN })]],
    ['the other pick is the same place', [pick(1, BAMBURGH), pick(2, BAMBURGH)]],
  ])('has no comparison when %s', (_name, answerPicks) => {
    expect(kinds({ answerPicks })).toEqual(['why', 'day', 'closer']);
  });

  it.each([
    ['the next day is not drawn', { upcomingEvents: [UPCOMING[0]] }],
    ['the next day is a travel day', { travelDayDates: new Set([SUN]) }],
    ['the place has no slot in it', { days: [DAYS[0], day(SUN, [slot(HAUXLEY, 'Low Hauxley', SUN)])] }],
    ['the next day lacks the event', { days: [DAYS[0], { date: SUN, eventSummaries: [] }] }],
  ])('has no "instead" when %s', (_name, over) => {
    expect(kinds(over)).toEqual(['why', 'compare', 'closer']);
  });

  it.each([['none set', null], ['blank', '  ']])('has no "Closer to home?" with home %s', (_name, homePlace) => {
    expect(kinds({ homePlace, answerPicks: [pick(1, BAMBURGH)] })).toEqual(['why', 'day']);
  });
});

describe('the subject', () => {
  it('is the highlighted pick when there is one', () => {
    expect(offers({ selectedPick: 2 })[0].question).toBe("Why is Low Hauxley rated 4★ for Saturday's sunrise?");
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

  it('is never read from earlier exchanges while the answer has picks of its own', () => {
    const history = [{ picks: [{ locationId: HAUXLEY, windowId: `${SAT}_sunrise` }] }];
    expect(offers({ answerPicks: [pick(1, 99)], history })).toBeNull();
  });

  it('comes from the newest earlier exchange with an eligible solar pick when the answer has none', () => {
    const history = [
      { picks: [{ locationId: ALNMOUTH, windowId: `${SAT}_sunrise` }] },
      {
        picks: [
          { locationId: HAUXLEY, windowId: `${SAT}_sunrise` },
          { locationId: BAMBURGH, windowId: `${SAT}_sunrise` },
        ],
      },
      { picks: [{ locationId: BAMBURGH, windowId: `${SAT}_astro` }] },
      { picks: [] },
      { picks: [{ locationId: 99, windowId: `${SAT}_sunrise` }] },
    ];
    const out = offers({ answerPicks: [], history });
    expect(out[0].question).toBe("Why is Low Hauxley rated 4★ for Saturday's sunrise?");
    expect(out[1].question).toBe("Which is better for Saturday's sunrise, Low Hauxley or Bamburgh?");
  });

  it('is none when nothing in the session has one', () => {
    expect(offers({ answerPicks: [], history: [{ picks: [] }] })).toBeNull();
    expect(offers({ answerPicks: undefined, history: undefined })).toBeNull();
  });
});

describe('what is left out', () => {
  it('a question already asked, and the next one moves up', () => {
    expect(kinds({ asked: new Set([WHY]) })).toEqual(['compare', 'day', 'closer']);
  });

  it('every follow-up when all were asked: an empty list, not the opening buttons', () => {
    expect(offers({ asked: new Set([WHY, COMPARE, DAY, CLOSER]) })).toEqual([]);
  });

  it('a sentence naming a place the server refuses', () => {
    const days = [day(SAT, [...places(SAT).slice(0, 1), slot(HAUXLEY, 'Low Hauxley #2', SAT)]), DAYS[1]];
    expect(kinds({ days })).toEqual(['why', 'day', 'closer']);
  });

  it('a sentence over 200 code points', () => {
    // "Why is " + name + " rated 4★ for Saturday's sunrise?" is 7 + name + 33.
    const long = (n) => [day(SAT, [slot(BAMBURGH, 'a'.repeat(n), SAT)]), DAYS[1]];
    expect(kinds({ days: long(160), answerPicks: [pick(1, BAMBURGH)] })).toContain('why');
    expect(kinds({ days: long(161), answerPicks: [pick(1, BAMBURGH)] })).not.toContain('why');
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
