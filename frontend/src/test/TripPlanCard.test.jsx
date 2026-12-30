/**
 * What a plan's card shows of a forecast's history (plan-a-shoot-plan.md §4): nothing, one sentence where the rating has
 * not moved, or the labelled graph.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import TripPlanCard from '../components/plan/TripPlanCard.jsx';
import { cardHistory } from '../utils/tripPlanPageWords.js';

const NOW = new Date('2026-05-10T09:00:00Z');
const YESTERDAY = '2026-05-09T11:00:00Z';
const LATER = '2026-05-10T08:00:00Z';
const rated = (at, stars) => ({ at, state: 'RATED', stars });
const stoodDown = (at) => ({ at, state: 'STOOD_DOWN', stars: null });
const factOf = (points, over = {}) => ({
  state: 'RATED', stars: 3, fresh: false, history: { points }, ...over,
});
const steady = (stars) => factOf([rated(YESTERDAY, stars), rated(LATER, stars)]);

function card(fact, baselinePassed = false) {
  return render(
    <ul>
      <TripPlanCard
        fact={fact}
        place={{ atLabel: 'Leave by 06:10' }}
        name="Sample Tor"
        best={false}
        kind="sunset"
        now={NOW}
        baselinePassed={baselinePassed}
        onRemove={() => {}}
      />
    </ul>,
  );
}

const line = () => screen.queryByTestId('trip-plan-card-steady');
const graph = () => screen.queryByRole('img');

describe('the sentence for a rating that has not moved', () => {
  it.each([
    [1, 'Poor', 'STAND_DOWN'],
    [2, 'Poor', 'STAND_DOWN'],
    [3, 'Maybe', 'MAYBE'],
    [4, 'Worth it', 'WORTH_IT'],
    [5, 'Standout', 'WORTH_IT'],
  ])('says a %i as “%s” since when, with its tier on the word alone and no graph', (stars, word, tier) => {
    card(steady(stars));
    expect(line().textContent).toBe(`Steady at “${word}” since yesterday.`);
    const marked = line().querySelector('[data-tier]');
    expect(marked.textContent).toBe(word);
    expect(marked).toHaveAttribute('data-tier', tier);
    expect(graph()).not.toBeInTheDocument();
  });

  it('names a weekday for an older first point', () => {
    card(factOf([rated('2026-05-07T11:00:00Z', 4), rated(LATER, 4)]));
    expect(line()).toHaveTextContent(/^Steady at “Worth it” since Thu\.$/);
  });

  it('is said before the baseline, and after it with a newer forecast', () => {
    expect(cardHistory(steady(3), { baselinePassed: false, now: NOW })).toStrictEqual({
      line: {
        before: 'Steady at “', word: 'Maybe', after: '” since yesterday.', tier: 'MAYBE',
      },
    });
    card(factOf(steady(3).history.points, { fresh: true }), true);
    expect(line()).toBeInTheDocument();
  });

  it('is dropped, with no graph in its place, once the baseline has passed with no newer forecast', () => {
    card(steady(3), true);
    expect(line()).not.toBeInTheDocument();
    expect(graph()).not.toBeInTheDocument();
  });
});

describe('the graph', () => {
  it.each([
    ['1 then 2, both Poor', [rated(YESTERDAY, 1), rated(LATER, 2)]],
    ['a gap between the same rating', [rated(YESTERDAY, 3), stoodDown('2026-05-09T20:00:00Z'), rated(LATER, 3)]],
    ['one rating and one gap', [rated(YESTERDAY, 3), stoodDown(LATER)]],
  ])('is drawn, labelled and captioned, for %s', (_, points) => {
    const { container } = card(factOf(points));
    expect(graph()).toHaveAccessibleName(/^Rating at each forecast: /);
    expect(screen.getByText('Rating at each forecast')).toHaveAttribute('aria-hidden', 'true');
    expect([...container.querySelectorAll('.wf-moved-label')].map((n) => n.textContent)).toContain('5★');
    expect(line()).not.toBeInTheDocument();
  });

  it('stays once the baseline has passed with no newer forecast, since it claims nothing about today', () => {
    card(factOf([rated(YESTERDAY, 3), rated(LATER, 4)]), true);
    expect(graph()).toBeInTheDocument();
  });
});

describe('nothing to show', () => {
  it.each([
    ['no point', []],
    ['one point', [rated(YESTERDAY, 3)]],
    ['never rated', [stoodDown(YESTERDAY), { at: LATER, state: 'NOT_RATED', stars: null }]],
  ])('draws nothing for %s', (_, points) => {
    card(factOf(points));
    expect(graph()).not.toBeInTheDocument();
    expect(line()).not.toBeInTheDocument();
    expect(screen.queryByText('Rating at each forecast')).not.toBeInTheDocument();
  });

  it('draws nothing before the update is read or for a place with no history', () => {
    expect(cardHistory(null, { baselinePassed: false, now: NOW })).toBeNull();
    expect(cardHistory({ history: null }, { baselinePassed: false, now: NOW })).toBeNull();
  });
});

describe('a place with no star', () => {
  it('draws a ruled-out Poor in the pill a rated Poor wears, with no rating behind it', () => {
    const { container } = card({ state: 'STOOD_DOWN', stars: null });

    const pill = container.querySelector('.wf-plan-card-rating .wf-callout-verdict-score');
    expect(pill).toHaveTextContent(/^Poor$/);
    expect(container.querySelector('[data-rating]')).toBeNull();
    expect(container.querySelector('.wf-plan-card-state')).toBeNull();
  });

  it('keeps "Not rated" as plain words', () => {
    const { container } = card({ state: 'NOT_RATED', stars: null });

    expect(container.querySelector('.wf-plan-card-state')).toHaveTextContent('Not rated');
    expect(container.querySelector('.wf-callout-verdict-score')).toBeNull();
  });
});

describe('a Standout on the plan page', () => {
  it('keeps its mark before the word beside the pill', () => {
    card(factOf([], { stars: 5 }));

    const standout = screen.getByTestId('trip-plan-standout');
    expect(standout).toHaveTextContent(/^Standout$/);
    expect(standout.querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'standout');
  });
});
