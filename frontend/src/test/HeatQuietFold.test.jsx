import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import HeatQuietFold from '../components/heatstrip/HeatQuietFold.jsx';
import { dayName } from '../utils/dayNames.js';

afterEach(cleanup);

const DAY = {
  date: '2026-08-05', name: dayName('2026-08-05', '2026-08-01'), today: false,
};
const TODAY = { ...DAY, name: dayName('2026-08-05', '2026-08-05'), today: true };

describe('HeatQuietFold', () => {
  it('is one button naming the day, the date, and that nothing is better than Poor', () => {
    render(<HeatQuietFold day={DAY} controls="body-1" open={false} topics={0} />);
    const fold = screen.getByTestId('wf-quiet-fold');
    expect(fold.tagName).toBe('BUTTON');
    expect(fold).toHaveAttribute('type', 'button');
    expect(fold).toHaveAttribute('data-date', '2026-08-05');
    expect(fold).toHaveClass('wf-quiet-fold');
    expect(fold).not.toHaveClass('today');
    expect(fold.querySelector('.wf-quiet-day').textContent).toBe('Wed 5,');
    expect(fold.querySelector('.wf-quiet-note').textContent).toBe('nothing better than Poor');
  });

  it('says Today for today\'s column and marks the button', () => {
    render(<HeatQuietFold day={TODAY} controls="b" open={false} topics={0} />);
    const fold = screen.getByTestId('wf-quiet-fold');
    expect(fold).toHaveClass('wf-quiet-fold', 'today');
    expect(fold.querySelector('.wf-quiet-day').textContent).toBe('Today, Wed 5,');
  });

  it('reports its state and its body through aria', () => {
    const { rerender } = render(<HeatQuietFold day={DAY} controls="a b" open={false} topics={0} />);
    expect(screen.getByTestId('wf-quiet-fold')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('wf-quiet-fold')).toHaveAttribute('aria-controls', 'a b');
    rerender(<HeatQuietFold day={DAY} controls="a b" open topics={0} />);
    expect(screen.getByTestId('wf-quiet-fold')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('wf-quiet-fold').querySelector('.wf-chev')).toHaveClass('wf-chev--open', 'wf-quiet-caret');
  });

  it('draws no topic count for none', () => {
    render(<HeatQuietFold day={DAY} controls="b" open={false} topics={0} />);
    expect(screen.queryByTestId('wf-quiet-topics')).toBeNull();
    expect([...screen.getByTestId('wf-quiet-fold').querySelectorAll('.sr-only')].filter((el) => el.textContent === ',')).toHaveLength(1);
  });

  it('counts one topic in the singular', () => {
    render(<HeatQuietFold day={DAY} controls="b" open={false} topics={1} />);
    expect(screen.getByTestId('wf-quiet-topics').textContent).toBe('1 topic');
    expect([...screen.getByTestId('wf-quiet-fold').querySelectorAll('.sr-only')].filter((el) => el.textContent === ',')).toHaveLength(2);
  });

  it('counts several topics in the plural', () => {
    render(<HeatQuietFold day={DAY} controls="b" open={false} topics={3} />);
    expect(screen.getByTestId('wf-quiet-topics').textContent).toBe('3 topics');
  });

  it('hands the date to the toggle handler when pressed', () => {
    const onToggle = vi.fn();
    render(<HeatQuietFold day={DAY} controls="b" open={false} topics={0} onToggle={onToggle} />);
    fireEvent.click(screen.getByTestId('wf-quiet-fold'));
    expect(onToggle.mock.calls).toEqual([['2026-08-05']]);
  });

  it('is inert without a toggle handler', () => {
    render(<HeatQuietFold day={DAY} controls="b" open={false} topics={0} />);
    expect(() => fireEvent.click(screen.getByTestId('wf-quiet-fold'))).not.toThrow();
  });
});
