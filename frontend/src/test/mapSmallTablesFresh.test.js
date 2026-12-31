import { describe, it, expect, beforeEach, vi } from 'vitest';

// Loaded afresh in each test so each module's own constant tables and formatters (event kinds, tier ladder, relative day
// words, list reasons, the UK date formatter) are evaluated during a test, where a changed entry can be seen.
let EVENT_KIND;
let TIER_RANK;
let betterNextWindow;
let landingHeader;
let LIST_REASON;
let listUnavailableReason;
let ukDateStr;
let escapeAnswered;
let markEscapeAnswered;

beforeEach(async () => {
  vi.resetModules();
  ({ EVENT_KIND } = await import('../utils/mapEvents.js'));
  ({ TIER_RANK, betterNextWindow, landingHeader } = await import('../utils/mapLanding.js'));
  ({ LIST_REASON, listUnavailableReason } = await import('../utils/mapListReason.js'));
  ({ ukDateStr } = await import('../utils/mapDates.js'));
  ({ escapeAnswered, markEscapeAnswered } = await import('../utils/mapEscape.js'));
});

describe('mapEvents — the kinds of row on the window control', () => {
  it('names solar, astro, aurora and high-water rows', () => {
    expect(EVENT_KIND).toEqual({ SOLAR: 'solar', ASTRO: 'astro', AURORA: 'aur', HW: 'hw' });
  });
});

describe('mapLanding — the header and the "next window is better" ladder', () => {
  const rowOf = (id, date, dayLabel, tier) => ({
    row: { id, date, dayLabel, eventType: 'SUNSET' }, index: id, verdict: { tier },
  });

  it('holds the three tiers of the ladder, lowest first', () => {
    expect(TIER_RANK).toEqual({ STAND_DOWN: 0, MAYBE: 1, WORTH_IT: 2 });
    expect(Object.isFrozen(TIER_RANK)).toBe(true);
  });

  it('lower-cases the second day only when it is one of the app\'s relative day words', () => {
    const header = (second) => landingHeader([
      rowOf(0, '2026-08-06', 'Today', 'MAYBE'), rowOf(1, '2026-08-07', second, 'MAYBE'),
    ]);
    expect(header('Tomorrow')).toBe('Today, or tomorrow?');
    expect(header('Tonight')).toBe('Today, or tonight?');
    expect(header('Today')).toBe('Today, or today?');
    expect(header('Friday')).toBe('Today, or Friday?');
  });

  it('says the next window is better on each step up the ladder, and never otherwise', () => {
    const better = (from, to) => betterNextWindow({
      rows: [rowOf(0, '2026-08-06', 'Today', from), rowOf(1, '2026-08-07', 'Tomorrow', to)], activeIndex: 0,
    });
    expect(better('STAND_DOWN', 'MAYBE')).toMatchObject({ index: 1, text: 'Tomorrow sunset is better' });
    expect(better('MAYBE', 'WORTH_IT')).toMatchObject({ index: 1 });
    expect(better('STAND_DOWN', 'WORTH_IT')).not.toBeNull();
    expect(better('MAYBE', 'MAYBE')).toBeNull();
    expect(better('WORTH_IT', 'MAYBE')).toBeNull();
    expect(better('MAYBE', 'UNRATED')).toBeNull();
  });
});

describe('mapListReason — why the list has nothing to open', () => {
  it('words each reason', () => {
    expect(LIST_REASON).toEqual({
      NO_WINDOW: 'No window is selected',
      PAST: 'A past window has no spot list',
      UNSCORED: 'This night is not scored yet, so no spot list',
      AURORA_UNRATED: 'The aurora is not rated yet, so no spot list',
      LOADING: 'This night’s spots are still loading',
      FAILED: 'Couldn’t load this night’s spots',
      FILLER: 'There is no forecast for this window, so no spot list',
      NO_CARD: 'There is no spot list for this window',
    });
  });

  it('picks the reason from the window on screen, and none when there is a card', () => {
    expect(listUnavailableReason(null, null)).toBe(LIST_REASON.NO_WINDOW);
    expect(listUnavailableReason({ kind: 'solar', past: true }, null)).toBe(LIST_REASON.PAST);
    expect(listUnavailableReason({ kind: 'astro', night: {}, scored: false }, null)).toBe(LIST_REASON.UNSCORED);
    expect(listUnavailableReason({ kind: 'solar', served: false }, null)).toBe(LIST_REASON.FILLER);
    expect(listUnavailableReason({ kind: 'solar', served: true }, null)).toBe(LIST_REASON.NO_CARD);
    expect(listUnavailableReason({ kind: 'solar' }, { key: 'card' })).toBeNull();
  });
});

describe('mapDates — the UK civil date', () => {
  it('is the UK date, which runs ahead of UTC for the last hour of a summer day', () => {
    expect(ukDateStr(new Date('2026-07-15T23:30:00Z'))).toBe('2026-07-16');
    expect(ukDateStr(new Date('2026-01-15T23:30:00Z'))).toBe('2026-01-15');
  });
});

describe('mapEscape — which Escape presses the pane has answered', () => {
  it('answers true only for an event it was told about', () => {
    const event = new KeyboardEvent('keydown', { key: 'Escape' });
    expect(escapeAnswered(event)).toBe(false);
    markEscapeAnswered(event);
    expect(escapeAnswered(event)).toBe(true);
  });

  it('never calls a truthy non-object answered, and marks nothing for one', () => {
    markEscapeAnswered('Escape');
    expect(escapeAnswered('Escape')).toBe(false);
    expect(escapeAnswered(1)).toBe(false);
    expect(escapeAnswered(null)).toBe(false);
  });
});
