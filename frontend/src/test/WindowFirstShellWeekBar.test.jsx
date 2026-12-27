import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, cleanup } from '@testing-library/react';
import { renderShellWithCtx } from './renderShellWithCtx.jsx';

/**
 * The This week bar's parts, in the order they sit (screen-spec.md D3): heading, help `?`, the week's best, the Further
 * ahead jump. `WindowFirstShellWeekBest.test.jsx` owns the best button's words and door; this pins the bar around it.
 */

vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(), ALMANAC_DAYS: 90 }));

const BEST = {
  key: '2026-08-10:SUNRISE', date: '2026-08-10', targetType: 'SUNRISE', dow: 'Mon', away: false, bestRating: 3,
  pickKind: 'best', pickRegion: 'North East', pickLocationId: 12, pickLocationName: 'Crimdon Beach', pickRating: 4,
};

const renderBar = async (cards) => {
  await renderShellWithCtx(
    { heatStripCards: cards },
    { onOpenMapTab: vi.fn(), forecastDates: ['2026-08-08', '2026-08-09', '2026-08-10'] },
  );
  return screen.getByTestId('this-week-bar');
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the This week bar', () => {
  it('holds the heading, the help, the week\'s best and the jump, in that order', async () => {
    const bar = await renderBar([BEST]);
    const ids = [...bar.children].map((el) => el.getAttribute('data-testid'));
    expect(ids).toEqual(['this-week-heading', 'guide-link', 'this-week-best', 'further-ahead-jump']);
  });

  it('keeps the week\'s best out of the bar when none is served', async () => {
    const bar = await renderBar([]);
    const ids = [...bar.children].map((el) => el.getAttribute('data-testid'));
    expect(ids).toEqual(['this-week-heading', 'guide-link', 'further-ahead-jump']);
  });

  it('makes the heading the section\'s focus target', async () => {
    await renderBar([BEST]);
    expect(screen.getByRole('heading', { level: 2, name: 'This week' })).toHaveAttribute('tabindex', '-1');
  });

  it('draws the best button as a plain button', async () => {
    await renderBar([BEST]);
    expect(screen.getByRole('button', { name: /the week's best/ })).toHaveAttribute('type', 'button');
  });

  it('hides the best button\'s arrow from assistive tech', async () => {
    await renderBar([BEST]);
    const [, arrow] = screen.getByRole('button', { name: /the week's best/ }).children;
    expect(arrow).toHaveAttribute('aria-hidden', 'true');
    expect(arrow).toHaveTextContent('›');
  });

  it('gives the best button a spoken tail', async () => {
    await renderBar([BEST]);
    const [, , tail] = screen.getByRole('button', { name: /the week's best/ }).children;
    expect(tail).toHaveClass('sr-only');
    expect(tail).toHaveTextContent(', the week\'s best, opens the map');
  });

  it('names the jump "Further ahead", its arrow hidden from the name', async () => {
    await renderBar([]);
    const jump = screen.getByRole('button', { name: 'Further ahead' });
    expect(jump).toHaveAttribute('type', 'button');
    expect(jump).toHaveTextContent(/^Further ahead ↓$/);
    expect(jump).toBe(screen.getByTestId('further-ahead-jump'));
  });
});
