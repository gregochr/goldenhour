import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A fresh module per test, so the field lists it holds are built while the test runs. */
let lite;

beforeEach(async () => {
  vi.resetModules();
  lite = await import('../utils/liteBriefing.js');
});

const slot = {
  locationName: 'Bamburgh', rating: 4, fierySkyPotential: 71, goldenHourPotential: 62,
  claudeSummary: 'Lit from below.', claudeHeadline: 'Go now',
};

describe('what a Lite reader is not served', () => {
  it('drops the potentials and the written why from score rows, keeping the rating', () => {
    const [row] = lite.stripScoreRows([
      { rating: 4, fierySkyPotential: 71, goldenHourPotential: 62, summary: 'Lit from below.' },
    ]);
    expect(row).toEqual({ rating: 4 });
  });

  it('drops the potentials and per-location prose from regioned and unregioned slots', () => {
    const out = lite.stripBriefingScores({
      days: [{ eventSummaries: [{ regions: [{ slots: [slot] }], unregioned: [slot] }] }],
    });
    const [event] = out.days[0].eventSummaries;
    const kept = { locationName: 'Bamburgh', rating: 4 };
    expect(event.regions[0].slots).toEqual([kept]);
    expect(event.unregioned).toEqual([kept]);
  });
});

describe('stripTideLightAndPicks', () => {
  const briefingOf = (eventSummaries) => ({ days: [{ date: '2026-12-27', eventSummaries }] });

  it.each(['SPRING_TIDE', 'KING_TIDE'])('blanks the time and detail of a %s window badge', (type) => {
    const out = lite.stripTideLightAndPicks(briefingOf([
      { window: { badges: [{ type, detail: 'HW 07:12', eventTime: '07:12' }] } },
    ]));
    expect(out.days[0].eventSummaries[0].window.badges)
      .toEqual([{ type, detail: null, eventTime: null }]);
  });

  it('keeps other badges, and a null badge, as they are', () => {
    const other = { type: 'SNOW', detail: 'On the tops', eventTime: '07:12' };
    const out = lite.stripTideLightAndPicks(briefingOf([{ window: { badges: [other, null] } }]));
    expect(out.days[0].eventSummaries[0].window.badges).toEqual([other, null]);
  });

  it('keeps a null event summary where it was', () => {
    const out = lite.stripTideLightAndPicks(briefingOf([null, { window: { pick: { rank: 1 } } }]));
    expect(out.days[0].eventSummaries).toEqual([null, { window: { pick: null } }]);
  });
});
