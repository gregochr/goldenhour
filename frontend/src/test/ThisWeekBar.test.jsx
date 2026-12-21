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
  it('renders the bar as its own root, with the class the lens reserve measures', () => {
    const { container } = renderBar();
    const bar = screen.getByTestId('this-week-bar');
    expect(bar.parentElement).toBe(container);
    expect(bar).toHaveClass('wf-sec-bar', 'wf-sec-bar-week');
  });

  it('names the heading "This week" alone and makes it a focus target', () => {
    renderBar({ weekBest: BEST });
    const heading = screen.getByRole('heading', { level: 2, name: 'This week' });
    expect(heading).toHaveAttribute('id', 'wf-this-week-h');
    expect(heading).toHaveAttribute('tabindex', '-1');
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

  it('names the week\'s best by its visible words, the stars and a spoken tail', () => {
    renderBar({ weekBest: BEST });
    expect(screen.getByRole('button', { name: /^Mon 10 sunrise, Crimdon Beach 4 stars,? the week's best, opens the map$/ }))
      .toHaveAttribute('data-testid', 'this-week-best');
  });

  it('leaves the stars out when the best has no rating', () => {
    renderBar({ weekBest: { ...BEST, rating: null } });
    expect(screen.getByTestId('this-week-best')).toHaveAccessibleName(
      /^Mon 10 sunrise, Crimdon Beach,? the week's best, opens the map$/,
    );
  });

  it('hands the press to openWeekBest with the event', () => {
    let pressed = null;
    const openWeekBest = vi.fn((event) => { pressed = event.currentTarget; });
    renderBar({ weekBest: BEST, openWeekBest });
    fireEvent.click(screen.getByTestId('this-week-best'));
    expect(openWeekBest).toHaveBeenCalledTimes(1);
    expect(pressed).toBe(screen.getByTestId('this-week-best'));
  });

  it('draws no best button without a best', () => {
    renderBar();
    expect(screen.queryByTestId('this-week-best')).toBeNull();
  });

  it('gives the jump the label it is handed as its name, and opens Further ahead on a press', () => {
    const openFurtherAhead = vi.fn();
    renderBar({ furtherAheadJumpLabel: 'Further ahead, 3 new', openFurtherAhead });
    fireEvent.click(screen.getByRole('button', { name: 'Further ahead, 3 new' }));
    expect(openFurtherAhead).toHaveBeenCalledTimes(1);
  });

  it('shows the watching count and no badge when only places are watched', () => {
    renderBar({ watchingCount: 2 });
    expect(screen.getByTestId('further-ahead-jump-watching')).toHaveTextContent('2');
    expect(screen.getByTestId('further-ahead-jump-watching')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByTestId('further-ahead-jump-badge')).toBeNull();
  });

  it('shows no watching mark for a count of zero', () => {
    renderBar();
    expect(screen.queryByTestId('further-ahead-jump-watching')).toBeNull();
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
