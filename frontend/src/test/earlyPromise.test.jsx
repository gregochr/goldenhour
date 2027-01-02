/**
 * "Early promise": the served qualifier on a thin "Worth it", from the card model to the notch.
 * Never re-derived from sample flags, never a pick.
 */
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { buildWindowCards } from '../utils/windowFirstCards.js';
import { buildHeatStripCards } from '../utils/windowFirstStrip.js';
import { heatCardView } from '../utils/heatCardView.js';
import HeatCardBody from '../components/heatstrip/HeatCardBody.jsx';
import HeatPickLegend from '../components/heatstrip/HeatPickLegend.jsx';

const TODAY = '2026-08-04';
const TOMORROW = '2026-08-05';
const KEY = `${TODAY}:SUNSET`;
const EVENTS = [{ date: TODAY, targetType: 'SUNSET' }];
const CLAUSE = 'early promise, too few places rated to be sure yet';

afterEach(cleanup);

const region = (regionName, meanRating, over = {}) => ({
  regionName,
  meanRating,
  displayVerdict: 'WORTH_IT',
  sampleSufficient: false,
  forcedSample: true,
  slots: [],
  ...over,
});

const cardFor = (regions, lens, win = {}) => buildWindowCards(
  EVENTS,
  [{ date: TODAY, eventSummaries: [{ targetType: 'SUNSET', regions, window: { verdict: 'WORTH_IT', ...win } }] }],
  TODAY, TOMORROW, new Set(), new Map(), lens,
)[0];

const tierLens = (entry) => ({
  limitMinutes: 45,
  reachMeasured: true,
  reachVerdicts: { 45: [{ date: TODAY, targetType: 'SUNSET', displayVerdict: 'WORTH_IT', ...entry }] },
});

describe('buildWindowCards earlyPromise', () => {
  it('reads the served window\'s flag', () => {
    expect(cardFor([region('A', 4.7)], undefined, { earlyPromise: true }).earlyPromise).toBe(true);
  });

  it('shows it on a picks-shaped body, where no region carries a mean', () => {
    const regions = [region('A', undefined), region('B', undefined)];
    expect(cardFor(regions, undefined, { earlyPromise: true }).earlyPromise).toBe(true);
  });

  it('takes the window\'s word over a tied region that sorts first, both ways round', () => {
    const tied = (flag) => [region('A', 4.0, { earlyPromise: flag }), region('B', 4.0, { earlyPromise: !flag })];
    expect(cardFor(tied(false), undefined, { earlyPromise: true }).earlyPromise).toBe(true);
    expect(cardFor(tied(true), undefined, {}).earlyPromise).toBe(false);
  });

  it('never derives it from the sample flags', () => {
    expect(cardFor([region('A', 4.7)]).earlyPromise).toBe(false);
  });

  it('reads the origin region when away with no tier, not the window', () => {
    const regions = [region('A', 4.7), region('B', 3.0, { earlyPromise: true })];
    const lens = { limitMinutes: null, origin: { id: 1, name: 'B', baseName: 'B' } };
    expect(cardFor(regions, lens).earlyPromise).toBe(true);
    const other = [region('A', 4.7, { earlyPromise: true }), region('B', 3.0)];
    expect(cardFor(other, lens, { earlyPromise: true }).earlyPromise).toBe(false);
  });

  it('wears the tier window\'s flag over the served window\'s', () => {
    expect(cardFor([region('A', 4.7)], tierLens({ earlyPromise: true })).earlyPromise).toBe(true);
    expect(cardFor([region('A', 4.7)], tierLens({}), { earlyPromise: true }).earlyPromise).toBe(false);
  });
});

describe('buildHeatStripCards earlyPromise', () => {
  const windowCard = { key: KEY, earlyPromise: true, pick: null };

  it('carries the card\'s flag', () => {
    const [card] = buildHeatStripCards(EVENTS, [windowCard], new Set(), [], TODAY);
    expect(card.earlyPromise).toBe(true);
  });

  it('says nothing for an away cell, even if a card were handed in', () => {
    const [card] = buildHeatStripCards(EVENTS, [windowCard], new Set([TODAY]), [], TODAY);
    expect(card.earlyPromise).toBe(false);
  });

  it('is false with no card', () => {
    const [card] = buildHeatStripCards(EVENTS, [], new Set(), [], TODAY);
    expect(card.earlyPromise).toBe(false);
  });
});

const stripCard = (over = {}) => ({
  key: KEY,
  date: TODAY,
  targetType: 'SUNSET',
  sunrise: false,
  label: 'Tonight sunset',
  time: '21:11',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  verdictMean: 4.7,
  blankedReason: null,
  pickKind: null,
  earlyPromise: true,
  away: false,
  pool: [],
  ...over,
});

const ctx = () => ({
  unscored: new Set(),
  highlightKeys: null,
  derived: new Map([[KEY, { best: null, sky: null, clearLine: false, topics: [] }]]),
  stoodInFrame: () => [],
  shaped: false,
  groundSets: null,
  unratedSets: null,
  cardWarnings: new Map(),
  isStarred: () => false,
});

describe('the spoken name', () => {
  const nameOf = (over) => heatCardView(stripCard(over), ctx(), false).accessibleName;

  it('says the early-promise clause with no pick', () => {
    expect(nameOf()).toContain(CLAUSE);
  });

  it('says nothing without the flag, and leaves a pick to speak alone', () => {
    expect(nameOf({ earlyPromise: false })).not.toContain('early promise');
    const picked = nameOf({ pickKind: 'also' });
    expect(picked).toContain('also good');
    expect(picked).not.toContain('early promise');
  });

  it('adds no ring or pick class', () => {
    expect(heatCardView(stripCard(), ctx(), false).className).toBe('wf-hc');
  });
});

describe('the notch', () => {
  it('draws "Early promise" with its title, and no data-pick', () => {
    render(<HeatPickLegend pickKind={null} />);
    const notch = screen.getByTestId('wf-heat-early');
    expect(notch).toHaveTextContent('Early promise');
    expect(notch).toHaveClass('wf-hc-lg');
    expect(notch).toHaveAttribute('data-early', 'true');
    expect(notch).not.toHaveAttribute('data-pick');
    expect(notch).toHaveAttribute('title', 'Rated highly, but too few places are rated to be sure yet');
    expect(notch).toHaveAttribute('aria-hidden', 'true');
  });

  const body = (over) => render(
    <HeatCardBody card={stripCard(over)} view={heatCardView(stripCard(over), ctx(), false)} anySky={false} />,
  );

  it('is mounted on a card with the flag and no pick', () => {
    body();
    expect(screen.getByTestId('wf-heat-early')).toHaveTextContent('Early promise');
    expect(screen.getByTestId('wf-heat-early').parentElement).toHaveClass('wf-hc-top');
  });

  it('gives way to a pick', () => {
    body({ pickKind: 'best' });
    expect(screen.getByTestId('wf-heat-legend')).toHaveTextContent('Best bet');
    expect(screen.queryByTestId('wf-heat-early')).toBeNull();
  });

  it('is absent without the flag', () => {
    body({ earlyPromise: false });
    expect(screen.queryByTestId('wf-heat-early')).toBeNull();
    expect(screen.queryByTestId('wf-heat-legend')).toBeNull();
  });
});
