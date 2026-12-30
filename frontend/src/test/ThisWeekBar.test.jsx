import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ThisWeekBar from '../components/shell/ThisWeekBar.jsx';
import { mockOpenGuide } from './guideContextMock.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const BEST = { name: 'Mon 10 sunrise', place: 'Crimdon Beach', rating: 4 };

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

  it('names the week\'s best by its visible words, the verdict word and a spoken tail', () => {
    renderBar({ weekBest: BEST });
    expect(screen.getByRole('button', { name: 'Mon 10 sunrise, Crimdon Beach, Worth it, the week\'s best, opens the map' }))
      .toHaveAttribute('data-testid', 'this-week-best');
  });

  it('names a Standout best, printing that word and saying Worth it after it', () => {
    renderBar({ weekBest: { ...BEST, rating: 5 } });
    const button = screen.getByRole('button', { name: 'Mon 10 sunrise, Crimdon Beach, Standout, Worth it, the week\'s best, opens the map' });
    expect(button.querySelector('[data-rating="5"] .wf-rmark')).toHaveAttribute('data-mark', 'standout');
  });

  it('truncates the name and place, never the rating: two parts that read as one line', () => {
    renderBar({ weekBest: BEST });
    const line = screen.getByTestId('this-week-best').querySelector('.wf-sec-best-t');

    expect(line.querySelector('.wf-sec-best-n').textContent).toBe('Mon 10 sunrise, Crimdon Beach,');
    expect(line.querySelector('.wf-sec-best-r [data-rating="4"]')).not.toBeNull();
    expect(line.textContent.replace(/\s+/g, ' ')).toBe('Mon 10 sunrise, Crimdon Beach, Worth it');
  });

  it('leaves the word out when the best has no rating', () => {
    renderBar({ weekBest: { ...BEST, rating: null } });
    expect(screen.getByRole('button', { name: 'Mon 10 sunrise, Crimdon Beach, the week\'s best, opens the map' }))
      .toHaveAttribute('data-testid', 'this-week-best');
  });

  it('hands the press to openWeekBest with the event', () => {
    let pressed = null;
    const openWeekBest = vi.fn((event) => { pressed = event.currentTarget; });
    renderBar({ weekBest: BEST, openWeekBest });
    const best = screen.getByRole('button', { name: /the week's best/ });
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
