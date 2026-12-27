import { describe, it, expect } from 'vitest';
import { questionButtons, windowWords } from '../utils/askQuestionButtons.js';

/** 09:00 UTC on Monday 5 October 2026: 10:00 in the UK. */
const NOW = new Date('2026-10-05T09:00:00Z');

describe('windowWords', () => {
  it.each([
    ['2026-10-05_sunrise', "this morning's sunrise"],
    ['2026-10-05_sunset', "this evening's sunset"],
    ['2026-10-06_sunrise', "tomorrow's sunrise"],
    ['2026-10-06_sunset', "tomorrow's sunset"],
    ['2026-10-07_sunrise', "Wednesday's sunrise"],
    ['2026-10-09_sunset', "Friday's sunset"],
  ])('%s is %s', (id, about) => {
    expect(windowWords(id, NOW)).toEqual({ about, when: `for ${about}` });
  });

  it('reads today on the UK clock, not the UTC one, either side of the UK midnight', () => {
    // 23:30 UTC on 5 October is 00:30 on the 6th in British Summer Time.
    const late = new Date('2026-10-05T23:30:00Z');
    expect(windowWords('2026-10-06_sunrise', late).about).toBe("this morning's sunrise");
    expect(windowWords('2026-10-07_sunset', late).about).toBe("tomorrow's sunset");
    // And a minute before it, the 6th is still tomorrow.
    expect(windowWords('2026-10-06_sunrise', new Date('2026-10-05T22:59:00Z')).about).toBe("tomorrow's sunrise");
  });

  it('with no window says the next few days', () => {
    expect(windowWords(null, NOW)).toEqual({ about: 'the next few days', when: 'over the next few days' });
    expect(windowWords(undefined, NOW)).toEqual({ about: 'the next few days', when: 'over the next few days' });
  });

  it.each([
    ['a night: astro', '2026-10-05_astro'],
    ['a night: aurora', '2026-10-05_aurora'],
    ['a malformed id', '2026-10-05'],
    ['an empty id', ''],
    ['a past date', '2026-10-04_sunset'],
    ['another spelling', 'astro:2026-10-11:ASTRO'],
  ])('offers nothing for %s', (_name, id) => {
    expect(windowWords(id, NOW)).toBeNull();
  });
});

const WORDS = { about: "tomorrow's sunrise", when: "for tomorrow's sunrise" };
const NONE = { status: 'off', locationIds: new Set() };
const MINE = { status: 'ready', locationIds: new Set([4]) };
const offered = (facts) => questionButtons({ words: WORDS, favourites: NONE, ...facts });
const kinds = (facts) => offered(facts).map((o) => o.kind);

describe('questionButtons', () => {
  it('words all three, in order', () => {
    expect(offered({ homePlace: 'Newcastle', favourites: MINE, placeName: 'Low Hauxley' })).toEqual([
      { kind: 'home', label: 'Best near home?', question: "Where is best near home for tomorrow's sunrise?" },
      {
        kind: 'places', label: 'Best of my places?', question: "Which of my places is best for tomorrow's sunrise?",
      },
      { kind: 'place', label: 'How is Low Hauxley?', question: "How is Low Hauxley for tomorrow's sunrise?" },
    ]);
  });

  it('says "over the next few days" in every sentence when there is no window', () => {
    const out = questionButtons({
      words: windowWords(null, NOW), homePlace: 'Newcastle', favourites: MINE, placeName: 'Low Hauxley',
    });
    expect(out.map((o) => o.question)).toEqual([
      'Where is best near home over the next few days?',
      'Which of my places is best over the next few days?',
      'How is Low Hauxley over the next few days?',
    ]);
  });

  it.each([
    ['unknown', undefined],
    ['none set', null],
    ['blank', '  '],
  ])('offers no home button when home is %s', (_name, homePlace) => {
    expect(kinds({ homePlace })).toEqual([]);
  });

  it.each([
    ['off', 'off'], ['Lite', 'locked'], ['loading', 'loading'], ['failed', 'error'],
  ])('offers no places button while the list is %s', (_name, status) => {
    expect(kinds({ favourites: { status, locationIds: new Set([4]) } })).toEqual([]);
  });

  it('counts enabled places and area members, never a bare stored id', () => {
    // A bookmark whose place is disabled is in placeIds and not in locationIds.
    expect(kinds({ favourites: { status: 'ready', locationIds: new Set(), placeIds: new Set([4]) } })).toEqual([]);
    // A bookmarked area's members are in locationIds with no star of their own.
    expect(kinds({ favourites: { status: 'ready', locationIds: new Set([7]), placeIds: new Set() } }))
      .toEqual(['places']);
  });

  it('offers no place button for no name, or one already asked in exactly these words', () => {
    expect(kinds({ placeName: null })).toEqual([]);
    expect(kinds({ placeName: '' })).toEqual([]);
    expect(kinds({ placeName: 'Low Hauxley', asked: new Set(["How is Low Hauxley for tomorrow's sunrise?"]) }))
      .toEqual([]);
    expect(kinds({ placeName: 'Low Hauxley', asked: new Set(["How is Low Hauxley for tomorrow's sunset?"]) }))
      .toEqual(['place']);
  });

  it('offers none of the three again once asked this session', () => {
    const asked = new Set([
      "Where is best near home for tomorrow's sunrise?", "Which of my places is best for tomorrow's sunrise?",
    ]);
    expect(kinds({
      homePlace: 'Newcastle', favourites: MINE, placeName: 'Low Hauxley', asked,
    })).toEqual(['place']);
  });

  it('offers the place only while the sentence is at most 200 code points', () => {
    // "How is " (7) + name + " for tomorrow's sunrise?" (24).
    const fits = 'a'.repeat(169);
    expect([...`How is ${fits} for tomorrow's sunrise?`]).toHaveLength(200);
    expect(kinds({ placeName: fits })).toEqual(['place']);
    expect(kinds({ placeName: `${fits}a` })).toEqual([]);
    // Counted in code points: a letter outside the BMP is one, though it is two UTF-16 units.
    expect(kinds({ placeName: `${'a'.repeat(168)}𝒜` })).toEqual(['place']);
  });

  it.each([
    "St Mary's Lighthouse", 'St Abb’s Head', 'Bamburgh (north) - causeway', 'Cow & Calf, Ilkley',
    'Saltburn-by-the-Sea / pier', 'Lindisfarne: the castle!', 'Café Point', 'Café Point', 'Area 51',
    'Five ★★★★☆ * ?',
  ])('offers a name the server accepts: %s', (placeName) => {
    expect(kinds({ placeName })).toEqual(['place']);
  });

  it.each([
    'Point [south]', 'Cove #2', 'Sea "Stack"', 'Beach + Dunes', '100% Point', 'Tarn; upper',
    'Hill 🌄', 'Zero​width', 'at@sign', 'under_score', '½ Way House',
  ])('offers no button for a name the server refuses: %s', (placeName) => {
    expect(kinds({ placeName })).toEqual([]);
  });
});
