import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatDayHeader from '../components/heatstrip/HeatDayHeader.jsx';
import { MATRIX_ROW } from '../utils/windowFirstMatrix.js';

afterEach(cleanup);

const DAY = {
  date: '2026-08-05', dow: 'Wed', dn: 5, today: false,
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

  it('says the word Today in the weekday\'s slot, and marks the tile', () => {
    render(<HeatDayHeader day={{ ...DAY, today: true }} column={1} />);
    const header = screen.getByTestId('wf-heat-day');
    expect(header).toHaveAttribute('data-today', 'true');
    expect(header.className).toBe('wf-hday today');
    expect(header.querySelector('.wf-hday-dow').textContent).toBe('Today');
  });

  it('ends in a rule the tree does not see', () => {
    render(<HeatDayHeader day={DAY} column={1} />);
    const rule = screen.getByTestId('wf-heat-day').querySelector('.wf-hday-rule');
    expect(rule).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('wf-heat-day').lastChild).toBe(rule);
  });
});
