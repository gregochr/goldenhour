import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  buildTideAlignmentIndex, lookupForWindow,
} from '../utils/locationSheet.js';
import { buildWindowSpots } from '../utils/windowFirstSpots.js';
import {
  matchState, nextAlignedRow, tideAccessibleClause, tideTierHeading, tierOf,
} from '../utils/mapTideFit.js';
import { starBreakdown } from '../utils/placeCard.js';
import { bestReachLine } from '../utils/bestReachLine.js';
import { buildSpot } from '../utils/mapViewModel.js';
import { buildRegionLocationRows } from '../utils/mapDrilldown.js';
import { stripModel } from '../utils/mapTideFit.js';
import { footerModel } from '../components/map/mapTideStripModel.js';
import { placeChipModel, tipTideLine } from '../utils/mapLabelLayout.js';
import { chipCandidates } from '../utils/mapLabels.js';
import { buildPickCards } from '../utils/askModel.js';
import { PickTide } from '../components/ask/AskPickFacts.jsx';
import HeatBestRow from '../components/heatstrip/HeatBestRow.jsx';
import { briefing, pick } from './askFixtures.js';

/**
 * The served {@code tideGood} fact (tide-water-level-plan.md P3): every reader of "does the tide suit this place"
 * follows it, while the sentences that say a water lands on the light stay on {@code tideAligned}. One fact each way:
 * timed and good; good but not timed (a high-water place in mid tide with plenty of water); neither.
 */

const DATE = '2026-12-27';
const TIMED = { tideState: 'HIGH', tideAligned: true, tideGood: true };
const GOOD_ONLY = { tideState: 'MID', tideAligned: false, tideGood: true };
const NOT_GOOD = { tideState: 'MID', tideAligned: false, tideGood: false };

const days = (fact) => [{
  date: DATE,
  eventSummaries: [{
    targetType: 'SUNRISE',
    window: { tideFacts: [{ locationId: 7, locationName: 'St Mary’s', ...fact }] },
    regions: [{ regionName: 'North East', slots: [{ locationId: 7, locationName: 'St Mary’s' }] }],
  }],
}];

const indexed = (fact) => lookupForWindow(buildTideAlignmentIndex(days(fact)), 7, 'St Mary’s', DATE, 'SUNRISE');
const spotFor = (fact) => buildWindowSpots(days(fact)[0].eventSummaries[0], null)[0];

describe('the one fallback, where the served fact is read', () => {
  it.each([
    ['timed and good', TIMED, true],
    ['good but not timed', GOOD_ONLY, true],
    ['not good', NOT_GOOD, false],
    ['no tideGood, aligned (Lite, inland-less old cache)', { tideState: 'HIGH', tideAligned: true }, true],
    ['no tideGood, not aligned', { tideState: 'HIGH', tideAligned: false }, false],
    ['neither served: unknown, no claim', { tideState: 'HIGH' }, null],
  ])('%s', (_, fact, good) => {
    expect(indexed(fact).good).toBe(good);
    expect(indexed(fact).aligned).toBe(fact.tideAligned ?? null);
    expect(spotFor(fact).tideGood).toBe(good);
    expect(spotFor(fact).tideAligned).toBe(fact.tideAligned ?? null);
  });

  it('never derives good from a match figure or a level', () => {
    const fact = { tideState: 'HIGH', tideAligned: false, tideMatch: 100, tideLevel: 1 };
    expect(indexed(fact).good).toBe(false);
  });
});

describe('the map tier and its words', () => {
  it('calls good water a match whether or not it is timed, and not good a miss', () => {
    expect(tierOf(indexed(TIMED))).toBe('match');
    expect(tierOf(indexed(GOOD_ONLY))).toBe('match');
    expect(tierOf(indexed(NOT_GOOD))).toBe('miss');
  });

  it('says the tide lands on the light only when it is timed', () => {
    expect(tideTierHeading('match', true, true)).toBe('Tide lands on the light');
    expect(tideTierHeading('match', true, false)).toBe('Good water at the light');
    expect(tideTierHeading('miss', true, false)).toBe('Wrong water, not wrong light');
  });

  it('names a water state only when it is timed', () => {
    expect(tideAccessibleClause('match', null, 'MID', false)).toBe('good water here');
    expect(tideAccessibleClause('match', null, 'HIGH', true)).toBe('high water, right here');
    expect(matchState('match', 'MID', false)).toBeNull();
    expect(matchState('match', 'HIGH', true)).toBe('HIGH');
    expect(matchState('miss', 'HIGH', false)).toBeNull();
  });

  const spot = (fact) => buildSpot({
    loc: { id: 7, name: 'St Mary’s', lat: 55.07, lon: -1.45, tideType: ['HIGH'] },
    tide: indexed(fact),
    rating: 4,
    driveMinutes: 20,
    tideCuesOn: true,
    activeStates: null,
    activeWindowPast: false,
    outcomeRatings: null,
    date: DATE,
    eventType: 'SUNRISE',
  });

  it('gives the chip its accessible name and tooltip line from the same facts', () => {
    const good = spot({ ...GOOD_ONLY, tideFitPhrase: 'mid tide, falling' });
    expect(placeChipModel({ spot: good }).ariaLabel).toBe('St Mary’s, 4 star, good water here');
    expect(tipTideLine(good)).toBe('Good water at the light — mid tide, falling');

    const timed = spot({ ...TIMED, tideFitPhrase: 'high water, falling' });
    expect(placeChipModel({ spot: timed }).ariaLabel).toBe('St Mary’s, 4 star, high water, right here');
    expect(tipTideLine(timed)).toBe('Tide lands on the light — high water, falling');

    expect(spot(NOT_GOOD).tideTier).toBe('miss');
  });

  it('keeps the good water a region row draws on the same facts', () => {
    const tideIndex = buildTideAlignmentIndex(days(GOOD_ONLY));
    const [row] = buildRegionLocationRows({
      regionName: 'North East', driveMap: new Map(), scoreIndex: null, tideIndex, date: DATE, targetType: 'SUNRISE',
      points: [{ id: 7, name: 'St Mary’s', rid: 'North East', r: [4] }],
    });
    expect(row).toMatchObject({ tideTier: 'match', tideState: 'MID', tideTimed: false });
  });

  it('breaks a label tie in favour of good water that is not timed, over a miss', () => {
    const tie = (name, fact) => ({ ...spot(fact), name, driveMinutes: 30 });
    const order = chipCandidates({ spots: [tie('A', NOT_GOOD), tie('B', GOOD_ONLY)], zoom: 13 });
    expect(order.map((s) => s.name)).toEqual(['B', 'A']);
  });
});

describe('the tide strip count', () => {
  it('counts a good but untimed place as having good water, not the water it wants', () => {
    const loc = { name: 'St Mary’s', lat: 55.07, lng: -1.45, coastal: true, tideTypes: ['HIGH'] };
    const model = stripModel({
      row: { kind: 'solar', date: DATE, eventType: 'SUNRISE', tide: { state: 'MID' } },
      spots: [{ ...loc, tideTier: tierOf(indexed(GOOD_ONLY)) }],
      bounds: { pad: () => ({ contains: () => true }) },
    });
    const { countText, restText } = footerModel(model);
    expect(`${countText}${restText}`).toBe('1 of 1 coastal spots have good water');
  });
});

describe('the next-window scan', () => {
  const rows = [
    { kind: 'solar', date: DATE, eventType: 'SUNRISE' },
    { kind: 'solar', date: DATE, eventType: 'SUNSET' },
  ];
  const index = (fact) => ({
    byId: new Map([[`7|${DATE}|SUNSET`, fact]]), byName: new Map(),
  });
  const goodHigh = { aligned: false, good: true, state: 'HIGH' };

  it('follows good water when no water is named', () => {
    expect(nextAlignedRow(rows, index(goodHigh), { id: 7 }, 0)).toBe(rows[1]);
    expect(nextAlignedRow(rows, index({ ...goodHigh, good: false }), { id: 7 }, 0)).toBe(-1);
  });

  it('stays on timing when a water is named, since the footer says it is on the light', () => {
    expect(nextAlignedRow(rows, index(goodHigh), { id: 7 }, 0, 'HIGH')).toBe(-1);
    expect(nextAlignedRow(rows, index({ ...goodHigh, aligned: true }), { id: 7 }, 0, 'HIGH')).toBe(rows[1]);
    expect(nextAlignedRow(rows, index({ ...goodHigh, aligned: true }), { id: 7 }, 0, 'LOW')).toBe(-1);
  });
});

describe('the star breakdown', () => {
  const say = (fact, rating = 5) => starBreakdown({
    rating, coastal: true, fact: { skyRating: 4, slotRating: rating, onTheLight: true, ...fact },
  });

  it('says on the light only for a timed tide that is on the light', () => {
    expect(say({ aligned: true, good: true }).detail).toBe('tide on the light +1');
    expect(say({ aligned: true, good: true, onTheLight: false }).detail).toBe('the tide it wants +1');
    expect(say({ aligned: false, good: true }).detail).toBe('good water here +1');
  });

  it('says badly timed only for a tide that is not good', () => {
    expect(say({ aligned: false, good: false }, 3).detail).toBe('tide badly timed −1');
    expect(say({ aligned: false, good: true }, 3)).toBeNull();
    expect(say({ aligned: null, good: null }, 3)).toBeNull();
  });
});

describe('the Best line on the card', () => {
  const best = (over) => bestReachLine({
    bestReach: {
      regionName: 'North East', locationName: 'St Mary’s', locationId: 7, rating: 5, tideState: 'MID', ...over,
    },
  });

  it('names the water only when it is timed', () => {
    const timed = best({ tideAligned: true, tideGood: true, tideState: 'HIGH' });
    expect(timed).toMatchObject({ tideGood: true, tideState: 'HIGH' });
    expect(timed.title).toBe('North East, high water — the water it wants');
    expect(timed.spoken).toBe('best St Mary’s, 5 stars, North East, high water, right here');
  });

  it('says good water here, and draws no state, when it is good but not timed', () => {
    const line = best({ tideAligned: false, tideGood: true });
    expect(line).toMatchObject({ tideGood: true, tideState: null });
    expect(line.title).toBe('North East, good water here');
    expect(line.spoken).toBe('best St Mary’s, 5 stars, North East, good water here');
  });

  it('says nothing about a tide that is not good', () => {
    const line = best({ tideAligned: false, tideGood: false });
    expect(line).toMatchObject({ tideGood: false, tideState: null });
    expect(line.title).toBe('North East');
  });

  it('draws the plain wave, with no letter, for good water that is not timed', () => {
    render(<HeatBestRow best={best({ tideAligned: false, tideGood: true })} />);
    const wave = screen.getByTestId('wf-heat-best-tide');
    expect(wave).not.toHaveAttribute('data-wide');
  });
});

describe('the Ask pick card', () => {
  const cardFor = (fact) => {
    const data = briefing().days;
    data[0].eventSummaries[0].window.tideFacts = [{
      locationId: 101, locationName: 'Whitby', ...fact,
    }];
    return buildPickCards([pick()], data, null)[0];
  };

  it('draws a plain wave and says good water here when good but not timed', () => {
    const card = cardFor(GOOD_ONLY);
    expect(card.tide).toMatchObject({ tier: 'match', state: 'MID', timed: false, clause: 'good water here' });
    render(<PickTide tide={card.tide} />);
    expect(screen.getByText('Tide: good water here')).toBeInTheDocument();
    expect(screen.getByText('good water')).toBeInTheDocument();
    expect(screen.queryByText('mid tide')).toBeNull();
  });

  it('keeps the state clause for a timed tide', () => {
    expect(cardFor(TIMED).tide).toMatchObject({ tier: 'match', timed: true, clause: 'high water, right here' });
  });

  it('is a miss when not good', () => {
    expect(cardFor(NOT_GOOD).tide.tier).toBe('miss');
  });
});
