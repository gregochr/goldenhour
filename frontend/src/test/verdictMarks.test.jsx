/** The marks and words of the map's labels, tooltip and key (verdict-words plan, phase 3). */
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { LocationChip } from '../components/map/MapLabelChips.jsx';
import MarkKey from '../components/map/MarkKey.jsx';
import MapLegendPanel from '../components/map/MapLegendPanel.jsx';
import VerdictMark from '../components/shared/VerdictMark.jsx';
import BestWord from '../components/map/BestWord.jsx';
import { placeChipModel, tipRatingLine } from '../utils/mapLabelLayout.js';
import { STANDOUT_WORD, VERDICT_WORDS, worthItCount } from '../utils/verdictWords.js';

const { WORTH_IT, MAYBE, STAND_DOWN } = VERDICT_WORDS;

const chip = (spot, words) => placeChipModel({ spot, words });

describe('a place label’s spoken name', () => {
  it('says the word straight after the place name', () => {
    expect(chip({ name: 'Bamburgh', rating: 4 }, true).ariaLabel).toBe(`Bamburgh, ${WORTH_IT}`);
  });

  it('says Worth it, then Standout, at five', () => {
    expect(chip({ name: 'Bamburgh', rating: 5 }, true).ariaLabel).toBe(`Bamburgh, ${WORTH_IT}, ${STANDOUT_WORD}`);
  });

  it('keeps the number on a past window', () => {
    expect(chip({ name: 'Bamburgh', rating: 5 }, false).ariaLabel).toBe('Bamburgh, 5 star');
  });

  it('says only the name while the place is unrated', () => {
    expect(chip({ name: 'Bamburgh', rating: null }, true).ariaLabel).toBe('Bamburgh');
  });
});

describe('a place label', () => {
  const draw = (words) => render(
    <LocationChip
      spot={{ name: 'Bamburgh', id: 1, rating: 5 }}
      words={words}
      rampHex={() => '#123456'}
      refCallback={() => {}}
      style={{}}
    />,
  );

  it('keeps the place name as its only text, with the number on data-rating', () => {
    draw(true);

    const label = screen.getByRole('button', { name: `Bamburgh, ${WORTH_IT}, ${STANDOUT_WORD}` });
    expect(label.textContent.trim()).toBe('Bamburgh');
    expect(label).toHaveAttribute('data-rating', '5');
  });

  it('prints the stars after the name on a past window', () => {
    draw(false);

    expect(screen.getByRole('button', { name: 'Bamburgh, 5 star' }).textContent.trim()).toBe('Bamburgh 5★');
  });
});

describe('the hover tooltip’s rating line', () => {
  it('speaks the word', () => {
    expect(tipRatingLine({ rating: 3 }, 'Tonight', true)).toBe(`Tonight · ${MAYBE}`);
  });

  it('keeps the stars and their word on a past window', () => {
    expect(tipRatingLine({ rating: 2 }, 'Tonight', false)).toBe(`Tonight · 2★ ${STAND_DOWN}`);
  });

  it('is the event alone while the place is unrated', () => {
    expect(tipRatingLine({ rating: null }, 'Tonight', true)).toBe('Tonight');
  });

  it('says a place outside the sub-regions is outside, whatever its rating', () => {
    expect(tipRatingLine({ rating: 5, gated: true }, 'Tonight', true)).toBe('Tonight · Outside your sub-regions');
  });
});

describe('VerdictMark', () => {
  it.each([[5, 'standout'], [4, 'worth-it'], [3, 'maybe'], [2, 'poor']])('draws %s as %s', (rating, mark) => {
    render(<span data-testid="host"><VerdictMark rating={rating} testId="m" /></span>);

    const drawn = screen.getByTestId('host').firstElementChild;
    expect(drawn).toHaveClass('wf-rmark');
    expect(drawn).toHaveAttribute('data-mark', mark);
    expect(drawn).toHaveAttribute('data-testid', 'm');
    expect(drawn).toHaveAttribute('aria-hidden', 'true');
    expect(drawn.childNodes).toHaveLength(0);
    expect(drawn.getAttribute('style')).toBeNull();
  });
});

describe('a 5★ place read aloud', () => {
  it('is always "Worth it" and then "Standout"', () => {
    render(<span data-testid="host"><BestWord rating={5} /></span>);

    expect(screen.getByTestId('host')).toHaveTextContent(`best ${WORTH_IT}, ${STANDOUT_WORD}`);
  });
});

describe('MarkKey', () => {
  it('names the four marks, best first', () => {
    render(<MarkKey />);

    const items = [...within(screen.getByTestId('wf-legend-marks')).getAllByText(/./, { selector: 'span' })];
    expect(items.map((item) => item.textContent)).toEqual([STANDOUT_WORD, WORTH_IT, MAYBE, STAND_DOWN]);
  });
});

describe('the legend popover', () => {
  const draw = (words) => render(
    <MapLegendPanel
      open
      words={words}
      onOpenChange={() => {}}
      handoverFraction={0}
      ringsEnabled={false}
      onToggleRings={() => {}}
    />,
  );

  it('keys the four marks and labels the ramp in words where the window speaks words', () => {
    draw(true);

    expect(screen.getByTestId('wf-legend-marks')).toBeInTheDocument();
    expect(screen.getByTestId('wf-legend-panel').textContent).toContain(`${STAND_DOWN}${MAYBE}${WORTH_IT}`);
  });

  it('keeps the whole-star labels and no marks otherwise', () => {
    draw(false);

    expect(screen.queryByTestId('wf-legend-marks')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-legend-panel').textContent)
      .toContain(`1★ ${STAND_DOWN.toLowerCase()}3★5★ ${WORTH_IT.toLowerCase()}`);
  });
});

describe('the count beside a word', () => {
  it('names the places beside Worth it', () => {
    expect(worthItCount(23, 38, true)).toBe('23 of 38 places');
  });

  it('keeps one place singular', () => {
    expect(worthItCount(1, 1, true)).toBe('1 of 1 place');
  });

  it('says what it counts beside any other word', () => {
    expect(worthItCount(8, 38, false)).toBe(`8 of 38 ${WORTH_IT.toLowerCase()}`);
  });
});
