import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { STANDOUT_WORD, VERDICT_WORDS } from '../utils/verdictWords.js';
import { NightScore, PickScore, PickTide, pickWhen } from '../components/ask/AskPickFacts.jsx';

/**
 * The facts the pick card and the "Plan this" view share (`components/ask/AskPickFacts.jsx`). The hosts'
 * own tests pin that each one mounts them; THIS file is the one place that pins what the spoken text
 * says, so the card and the plan view cannot drift apart in how a screen reader hears a pick.
 */

const card = (over = {}) => ({
  rank: 1, verdict: 'WORTH_IT', verdictLabel: 'Worth it', rating: 5, dayWord: 'Mon', eventTime: '18:41', ...over,
});

const MATCH = { tier: 'match', state: 'HIGH', shortfall: null, clause: 'high water, right here' };
const MISS = { tier: 'miss', state: 'MID', shortfall: 'DOWN', clause: 'wants the water lower' };

describe('pickWhen', () => {
  it('is the weekday and the served time', () => {
    expect(pickWhen(card())).toEqual(['Mon 18:41']);
  });

  it('is the weekday alone when the slot carries no time', () => {
    expect(pickWhen(card({ eventTime: null }))).toEqual(['Mon']);
  });
});

describe('PickScore', () => {
  const mark = () => screen.getByTestId('score').querySelector('.wf-rmark');

  it.each([
    [4, 'WORTH_IT', 'Worth it', 'worth-it'],
    [3, 'MAYBE', 'Maybe', 'maybe'],
    [2, 'STAND_DOWN', 'Poor', 'poor'],
    [1, 'STAND_DOWN', 'Poor', 'poor'],
  ])('says a %i as its word, with that word’s mark and no star', (rating, verdict, word, shape) => {
    render(<PickScore card={card({ rating, verdict, verdictLabel: word })} testId="score" />);

    const score = screen.getByTestId('score');
    expect(score).toHaveAttribute('data-tier', verdict);
    expect(score).toHaveClass('wf-ask-sc');
    expect(score.textContent).toBe(` ${word}`);
    expect(mark()).toHaveAttribute('data-mark', shape);
    expect(mark()).toHaveAttribute('aria-hidden', 'true');
  });

  it('says a 5 as Standout, with "Worth it" spoken after it and the Standout mark', () => {
    render(<PickScore card={card()} testId="score" />);

    const score = screen.getByTestId('score');
    expect(score.textContent).toBe(' Standout, Worth it');
    expect(score.querySelector('.sr-only')).toHaveTextContent(/^, Worth it$/);
    expect(mark()).toHaveAttribute('data-mark', 'standout');
  });

  it('prints the served word alone, with no mark, for a place with no rating', () => {
    render(<PickScore card={card({ rating: null, verdict: 'AWAITING', verdictLabel: 'Not scored' })} testId="score" />);

    expect(screen.getByTestId('score')).toHaveTextContent(/^Not scored$/);
    expect(mark()).toBeNull();
  });

  it('adds a host’s class after its own', () => {
    render(<PickScore card={card()} testId="score" className="wf-ask-plh-sc" />);

    expect(screen.getByTestId('score').className).toBe('wf-ask-sc wf-ask-plh-sc');
  });
});

describe('NightScore', () => {
  const night = (over = {}) => ({ kind: 'astro', astroStars: 5, auroraStars: 5, ...over });
  const pill = (kind) => screen.getByTestId(`score-${kind}`);
  const seen = (kind) => pill(kind).querySelector('[aria-hidden="true"]');
  const spoken = (kind) => pill(kind).querySelector('.sr-only');

  it('says an astro 5 as plain Worth it and an aurora 5 as Standout, in print, speech and mark', () => {
    render(<NightScore card={night()} testId="score" />);

    expect(seen('sky')).toHaveTextContent(new RegExp(`^sky ${VERDICT_WORDS.WORTH_IT}$`));
    expect(spoken('sky')).toHaveTextContent(new RegExp(`^Sky forecast ${VERDICT_WORDS.WORTH_IT}$`));
    expect(pill('sky').querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'worth-it');
    expect(seen('aurora')).toHaveTextContent(new RegExp(`^aurora ${STANDOUT_WORD}$`));
    expect(spoken('aurora'))
      .toHaveTextContent(new RegExp(`^Aurora forecast ${VERDICT_WORDS.WORTH_IT}, ${STANDOUT_WORD}$`));
    expect(pill('aurora').querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'standout');
  });

  it('marks the aurora figure as green and not the sky one, at the same rating', () => {
    render(<NightScore card={night({ astroStars: 3, auroraStars: 3 })} testId="score" />);

    const green = (kind) => pill(kind).querySelector('.wf-rmark').getAttribute('data-night');
    expect(green('aurora')).toBe('aurora');
    expect(green('sky')).toBeNull();
  });

  it('draws nothing for a night with neither rating', () => {
    const { container } = render(<NightScore card={night({ astroStars: null, auroraStars: null })} testId="score" />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('PickTide', () => {
  it('leads the spoken clause with "Tide: " by default — the card has no visible label of its own', () => {
    const { container } = render(<PickTide tide={MISS} />);

    expect(container.querySelector('.sr-only')).toHaveTextContent(/^Tide: wants the water lower$/);
  });

  it('leads a matched tide’s clause the same way', () => {
    const { container } = render(<PickTide tide={MATCH} />);

    expect(container.querySelector('.sr-only')).toHaveTextContent(/^Tide: high water, right here$/);
  });

  it('reads the clause bare when labelled is false — the plan view’s <dt> already says Tide, once', () => {
    const { container } = render(<PickTide tide={MATCH} labelled={false} />);

    expect(container.querySelector('.sr-only')).toHaveTextContent(/^high water, right here$/);
  });

  it('hides the visible state word from assistive technology, so the fact is said once', () => {
    render(<PickTide tide={MATCH} />);

    expect(screen.getByText('high water')).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws no spoken clause when the fact carries none, and no word for a state it does not know', () => {
    const { container } = render(<PickTide tide={{ tier: 'match', state: null, clause: null }} />);

    expect(container.querySelector('.sr-only')).toBeNull();
    expect(screen.queryByText(/water|tide/i)).toBeNull();
  });
});
