import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import HeatQuietCell from '../components/heatstrip/HeatQuietCell.jsx';
import { dayName } from '../utils/dayNames.js';

afterEach(cleanup);

const DAY = {
  date: '2026-08-05', name: dayName('2026-08-05', '2026-08-01'), today: false,
};

const cell = (over = {}) => (
  <HeatQuietCell
    day={DAY}
    column={3}
    slot="am"
    foldBase="b"
    quietDates={new Set()}
    quietOpen={new Set()}
    {...over}
  >
    <span data-testid="card">card</span>
  </HeatQuietCell>
);

describe('HeatQuietCell', () => {
  it('is a transparent cell for a day that is not quiet: the body, no fold, no markers', () => {
    const { container } = render(cell());
    const root = container.firstChild;
    expect(root).toHaveClass('wf-day-cell', 'wf-day-cell-am');
    expect(root).not.toHaveAttribute('data-quiet');
    expect(root).not.toHaveAttribute('data-testid');
    expect(root.style.getPropertyValue('--c')).toBe('3');
    expect(screen.queryByTestId('wf-quiet-fold')).toBeNull();
    const body = root.querySelector('.wf-day-body');
    expect(body).toHaveAttribute('id', 'b-2026-08-05-am');
    expect(body).toHaveAttribute('data-date', '2026-08-05');
    expect(body).not.toHaveAttribute('hidden');
    expect(body).toContainElement(screen.getByTestId('card'));
  });

  it('names its row in its class and its body id', () => {
    const { container } = render(cell({ slot: 'pm' }));
    expect(container.firstChild).toHaveClass('wf-day-cell-pm');
    expect(container.firstChild).not.toHaveClass('wf-day-cell-am');
    expect(container.querySelector('.wf-day-body')).toHaveAttribute('id', 'b-2026-08-05-pm');
  });

  it('marks a quiet day\'s cell, and hides its folded body', () => {
    const { container } = render(cell({ quietDates: new Set(['2026-08-05']) }));
    expect(container.firstChild).toHaveAttribute('data-quiet', 'true');
    expect(container.firstChild).toHaveAttribute('data-testid', 'wf-quiet-cell');
    expect(container.querySelector('.wf-day-body')).toHaveAttribute('hidden');
  });

  it('shows an opened quiet day\'s body', () => {
    const { container } = render(cell({
      quietDates: new Set(['2026-08-05']), quietOpen: new Set(['2026-08-05']),
    }));
    expect(container.querySelector('.wf-day-body')).not.toHaveAttribute('hidden');
  });

  it('carries the fold button in the sunrise cell of a quiet day, controlling both bodies', () => {
    render(cell({ quietDates: new Set(['2026-08-05']) }));
    const fold = screen.getByTestId('wf-quiet-fold');
    expect(fold).toHaveAttribute('aria-controls', 'b-2026-08-05-am b-2026-08-05-pm');
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('wf-quiet-topics')).toBeNull();
  });

  it('reports an opened day through the fold', () => {
    render(cell({ quietDates: new Set(['2026-08-05']), quietOpen: new Set(['2026-08-05']) }));
    expect(screen.getByTestId('wf-quiet-fold')).toHaveAttribute('aria-expanded', 'true');
  });

  it('carries no fold in the sunset cell, even for a quiet day', () => {
    render(cell({ slot: 'pm', quietDates: new Set(['2026-08-05']) }));
    expect(screen.queryByTestId('wf-quiet-fold')).toBeNull();
  });

  it('hands the date to the toggle handler when the fold is pressed', () => {
    const onToggle = vi.fn();
    render(cell({ quietDates: new Set(['2026-08-05']), onToggle }));
    fireEvent.click(screen.getByTestId('wf-quiet-fold'));
    expect(onToggle.mock.calls).toEqual([['2026-08-05']]);
  });

  it('puts the fold ahead of the body in the cell', () => {
    const { container } = render(cell({ quietDates: new Set(['2026-08-05']) }));
    expect([...container.firstChild.children].map((el) => el.tagName)).toEqual(['BUTTON', 'DIV']);
  });

  it('treats another quiet day as no reason to fold this one', () => {
    const { container } = render(cell({ quietDates: new Set(['2026-08-06']) }));
    expect(container.firstChild).not.toHaveAttribute('data-quiet');
    expect(container.querySelector('.wf-day-body')).not.toHaveAttribute('hidden');
  });
});
