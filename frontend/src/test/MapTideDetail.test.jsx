import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import MapTideDetail from '../components/map/MapTideDetail.jsx';

const BASE = { type: 'KING_TIDE', sunWord: 'Fri', kindWord: 'high' };
const text = () => screen.getByTestId('wf-pulldown-tide-detail').textContent;

describe('MapTideDetail: the served pieces only, each optional piece dropped cleanly', () => {
  it('an aligned window with every piece', () => {
    render(<MapTideDetail detail={{
      ...BASE, eventTime: '08:22', align: 'HW', time: '08:40', gap: '18 min after', height: '4.9 m', station: 'Whitby',
    }}
    />);
    expect(text()).toBe('Fri 08:22 · high water 08:40, 18 min after · 4.9 m · Whitby');
  });

  it('an aligned window with only its kind: no time, gap, height or station', () => {
    render(<MapTideDetail detail={{ ...BASE, align: 'LW', kindWord: 'low' }} />);
    expect(text()).toBe('Fri · low water');
  });

  it('a mid-tide window with no time says only so', () => {
    render(<MapTideDetail detail={{ ...BASE, eventTime: '08:22', align: null }} />);
    expect(text()).toBe('Fri 08:22 · mid tide');
    expect(screen.getByTestId('wf-pulldown-tide-detail')).toHaveAttribute('data-align', 'mid');
  });
});
