import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ThisWeekBar from '../components/shell/ThisWeekBar.jsx';
import { mockOpenGuide } from './guideContextMock.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const BEST = { name: 'tomorrow sunset', place: 'Hasty Bank', rating: 4 };

const renderBar = (over = {}) => render(
  <ThisWeekBar
    isMobile={false}
    age="3 hours ago"
    weekBest={null}
    openWeekBest={vi.fn()}
    furtherAheadJumpLabel={undefined}
    openFurtherAhead={vi.fn()}
    watchingCount={0}
    comingUpBadge={null}
    {...over}
  />,
);

afterEach(() => {
  cleanup();
  mockOpenGuide.mockClear();
});

describe('ThisWeekBar', () => {
  it('renders the bar as its own root', () => {
    const { container } = renderBar();
    expect(screen.getByTestId('this-week-bar').parentElement).toBe(container);
  });

  it('carries the class the lens reserve measures', () => {
    renderBar();
    expect(screen.getByTestId('this-week-bar')).toHaveClass('wf-sec-bar', 'wf-sec-bar-week');
  });

  it('names the heading "This week" alone', () => {
    renderBar({ weekBest: BEST });
    expect(screen.getByRole('heading', { level: 2, name: 'This week' })).toHaveAttribute('id', 'wf-this-week-h');
  });

  it('makes the heading a focus target', () => {
    renderBar();
    expect(screen.getByRole('heading', { level: 2, name: 'This week' })).toHaveAttribute('tabindex', '-1');
  });

  it('draws the help in its compact size on a phone', () => {
    renderBar({ isMobile: true });
    expect(screen.getByRole('button', { name: 'What the colours and outlines mean' }))
      .toHaveClass('wf-guide-link--compact');
  });

  it('draws the help in its default size otherwise', () => {
    renderBar();
    expect(screen.getByRole('button', { name: 'What the colours and outlines mean' }))
      .not.toHaveClass('wf-guide-link--compact');
  });

  it('opens the guide at the key section with the forecast age as its note', () => {
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'What the colours and outlines mean' }));
    expect(mockOpenGuide).toHaveBeenCalledWith(
      'reading-the-forecast', 'fixed', expect.objectContaining({ note: 'Last forecast run 3 hours ago' }),
    );
  });

  it('opens the guide with no note when there is no age', () => {
    renderBar({ age: null });
    fireEvent.click(screen.getByRole('button', { name: 'What the colours and outlines mean' }));
    expect(mockOpenGuide).toHaveBeenCalledWith(
      'reading-the-forecast', 'fixed', expect.objectContaining({ note: undefined }),
    );
  });

  it('names the week\'s best by its visible words, the star read as "stars", and a spoken tail', () => {
    renderBar({ weekBest: BEST });
    expect(screen.getByRole('button', { name: 'Best: tomorrow sunset · Hasty Bank 4 stars, opens the map' }))
      .toHaveAttribute('data-testid', 'this-week-best');
  });

  it('says "1 star" for a single star', () => {
    renderBar({ weekBest: { ...BEST, rating: 1 } });
    expect(screen.getByRole('button', { name: 'Best: tomorrow sunset · Hasty Bank 1 star, opens the map' }))
      .toBeInTheDocument();
  });

  it('prints the stars as a glyph hidden from the name', () => {
    renderBar({ weekBest: BEST });
    const glyph = screen.getByTestId('this-week-best').querySelector('.wf-sec-best-r [aria-hidden="true"]');
    expect(glyph).toHaveTextContent('4★');
  });

  it('gives way in order: the window, then the place, never the stars', () => {
    renderBar({ weekBest: BEST });
    const line = screen.getByTestId('this-week-best').querySelector('.wf-sec-best-t');

    expect(line.querySelector('.wf-sec-best-w').textContent).toBe('Best: tomorrow sunset');
    expect(line.querySelector('.wf-sec-best-n').textContent).toBe('Hasty Bank');
    expect(line.querySelector('.wf-sec-best-r [aria-hidden="true"]').textContent).toBe(' 4★');
  });

  it('names an area with the card\'s verdict word and no stars where there is no place', () => {
    renderBar({
      weekBest: { name: 'tomorrow sunset', place: null, rating: null, region: 'Northumberland & Tyneside', word: 'Maybe' },
    });
    const button = screen.getByRole('button', {
      name: 'Best: tomorrow sunset · Northumberland & Tyneside, Maybe, opens the map',
    });
    expect(button.textContent).not.toContain('★');
    expect(button.querySelector('.wf-sec-best-r:last-child').textContent).toBe(', Maybe');
  });

  it('draws the arrow hidden from assistive tech', () => {
    renderBar({ weekBest: BEST });
    const arrow = screen.getByTestId('this-week-best').querySelector(':scope > [aria-hidden="true"]');
    expect(arrow).toHaveTextContent('›');
  });

  it('hands the press to openWeekBest with the event', () => {
    let pressed = null;
    const openWeekBest = vi.fn((event) => { pressed = event.currentTarget; });
    renderBar({ weekBest: BEST, openWeekBest });
    const best = screen.getByRole('button', { name: /^Best: tomorrow sunset/ });
    fireEvent.click(best);
    expect(openWeekBest).toHaveBeenCalledTimes(1);
    expect(pressed).toBe(best);
  });

  it('draws no best button without a best', () => {
    renderBar();
    expect(screen.queryByTestId('this-week-best')).toBeNull();
  });

  it('gives the jump the label it is handed as its name', () => {
    renderBar({ furtherAheadJumpLabel: 'Further ahead, 3 new' });
    expect(screen.getByRole('button', { name: 'Further ahead, 3 new' })).toHaveAttribute('data-testid', 'further-ahead-jump');
  });

  it('opens Further ahead on a press of the jump', () => {
    const openFurtherAhead = vi.fn();
    renderBar({ openFurtherAhead });
    fireEvent.click(screen.getByRole('button', { name: 'Further ahead' }));
    expect(openFurtherAhead).toHaveBeenCalledTimes(1);
  });

  it('shows the watching count, hidden from assistive tech', () => {
    renderBar({ watchingCount: 2 });
    expect(screen.getByTestId('further-ahead-jump-watching')).toHaveTextContent(/^2$/);
    expect(screen.getByTestId('further-ahead-jump-watching')).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows no badge when only places are watched', () => {
    renderBar({ watchingCount: 2 });
    expect(screen.queryByTestId('further-ahead-jump-badge')).toBeNull();
  });

  it('shows no watching mark, and no stray zero, for a count of zero', () => {
    renderBar();
    expect(screen.queryByTestId('further-ahead-jump-watching')).toBeNull();
    expect(screen.getByRole('button', { name: 'Further ahead' })).toHaveTextContent(/^Further ahead ↓$/);
  });

  it('shows the badge\'s count in the ordinary band', () => {
    renderBar({ comingUpBadge: { band: 'normal', count: 3 } });
    const badge = screen.getByTestId('further-ahead-jump-badge');
    expect(badge).toHaveTextContent('3');
    expect(badge).toHaveAttribute('class', 'wf-jump-badge');
    expect(badge).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows a diamond in the rare band', () => {
    renderBar({ comingUpBadge: { band: 'interrupt', count: 3 } });
    const badge = screen.getByTestId('further-ahead-jump-badge');
    expect(badge).toHaveTextContent('◆');
    expect(badge).toHaveAttribute('class', 'wf-jump-badge wf-jump-badge-rare');
  });
});

describe('ThisWeekBar, the week\'s best on a phone', () => {
  const REGION = {
    name: 'tomorrow sunset', place: null, rating: null, region: 'Northumberland & Tyneside', word: 'Worth it',
  };
  const line = () => screen.getByTestId('this-week-best').querySelector('.wf-sec-best-t');
  const shown = () => [...line().querySelectorAll('.wf-sec-best-n, .wf-sec-best-r')].map((el) => el.textContent);

  it('puts the subject first and drops the visible "Best: "', () => {
    renderBar({ isMobile: true, weekBest: BEST });
    expect(shown()).toEqual(['Hasty Bank', ' 4★4 stars', ' · tomorrow', ' sunset']);
    expect(line()).not.toHaveTextContent('Best:');
  });

  it('is named by its visible words, then what the line is and what the press does', () => {
    renderBar({ isMobile: true, weekBest: BEST });
    expect(screen.getByRole('button', {
      name: 'Hasty Bank 4 stars · tomorrow sunset, the week’s best, opens the map',
    })).toBeInTheDocument();
  });

  it('keeps a date whole with its weekday in the part that goes last', () => {
    renderBar({ isMobile: true, weekBest: { ...BEST, name: 'Thu 31 sunrise' } });
    expect(shown().slice(2)).toEqual([' · Thu 31', ' sunrise']);
  });

  it('names an area by its short name with the card\'s word', () => {
    renderBar({ isMobile: true, weekBest: REGION });
    expect(screen.getByRole('button', {
      name: 'Northumb., Worth it · tomorrow sunset, the week’s best, opens the map',
    })).toBeInTheDocument();
  });

  it('leaves desktop and tablet with the window first and the full area name', () => {
    renderBar({ weekBest: REGION });
    expect(screen.getByRole('button', {
      name: 'Best: tomorrow sunset · Northumberland & Tyneside, Worth it, opens the map',
    })).toBeInTheDocument();
  });
});
