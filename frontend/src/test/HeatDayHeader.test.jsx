import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatDayHeader from '../components/heatstrip/HeatDayHeader.jsx';
import { MATRIX_ROW } from '../utils/windowFirstMatrix.js';
import { dayName } from '../utils/dayNames.js';

afterEach(cleanup);

const DAY = {
  date: '2026-08-05', name: dayName('2026-08-05', '2026-08-01'), today: false,
};

describe('HeatDayHeader', () => {
  it('names the weekday and the date once, in the header row of its column', () => {
    render(<HeatDayHeader day={DAY} column={3} />);
    const header = screen.getByTestId('wf-heat-day');
    expect(header).toHaveAttribute('data-date', '2026-08-05');
    expect(header).not.toHaveAttribute('data-today');
    expect(header.className).toBe('wf-hday');
    expect(header.style.getPropertyValue('--c')).toBe('3');
    expect(header.style.getPropertyValue('--r')).toBe(String(MATRIX_ROW.header));
    expect(header.querySelector('.wf-hday-dow').textContent).toBe('Wed');
    expect(header.querySelector('.wf-hday-dn').textContent).toBe('5');
  });

  it('says the word Today in the weekday\'s slot, the date after it, and marks the tile', () => {
    const name = dayName('2026-08-05', '2026-08-05');
    render(<HeatDayHeader day={{ ...DAY, name, today: true }} column={1} />);
    const header = screen.getByTestId('wf-heat-day');
    expect(header).toHaveAttribute('data-today', 'true');
    expect(header.className).toBe('wf-hday today');
    expect(header.querySelector('.wf-hday-dow').textContent).toBe('Today');
    expect(header.querySelector('.wf-hday-dn').textContent).toBe('Wed 5');
  });

  it('says Tomorrow and its date the same way, and Yesterday for a past window', () => {
    const { rerender } = render(<HeatDayHeader day={{ ...DAY, name: dayName('2026-08-05', '2026-08-04') }} column={1} />);
    const header = () => screen.getByTestId('wf-heat-day');
    expect(header().querySelector('.wf-hday-dow').textContent).toBe('Tomorrow');
    expect(header().querySelector('.wf-hday-dn').textContent).toBe('Wed 5');
    rerender(<HeatDayHeader day={{ ...DAY, name: dayName('2026-08-05', '2026-08-06') }} column={1} />);
    expect(header().querySelector('.wf-hday-dow').textContent).toBe('Yesterday');
  });

  it('is spoken as one phrase and draws the visible slots out of the tree', () => {
    const { rerender } = render(<HeatDayHeader day={DAY} column={1} />);
    expect(screen.getByTestId('wf-heat-day').querySelector('.sr-only').textContent).toBe('Wed 5');
    expect(screen.getByTestId('wf-heat-day').querySelector('.wf-hday-dow')).toHaveAttribute('aria-hidden', 'true');
    rerender(<HeatDayHeader day={{ ...DAY, name: dayName('2026-08-05', '2026-08-04') }} column={1} />);
    expect(screen.getByTestId('wf-heat-day').querySelector('.sr-only').textContent).toBe('Tomorrow, Wed 5');
  });

  it('ends in a rule the tree does not see', () => {
    render(<HeatDayHeader day={DAY} column={1} />);
    const rule = screen.getByTestId('wf-heat-day').querySelector('.wf-hday-rule');
    expect(rule).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('wf-heat-day').lastChild).toBe(rule);
  });
});
