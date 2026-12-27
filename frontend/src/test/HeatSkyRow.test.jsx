import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatSkyRow from '../components/heatstrip/HeatSkyRow.jsx';

afterEach(cleanup);

describe('HeatSkyRow', () => {
  it('is reserved, present and empty, with no sky', () => {
    render(<HeatSkyRow sky={null} />);
    const row = screen.getByTestId('wf-heat-sky');
    expect(row).toBeEmptyDOMElement();
    expect(row).toHaveAttribute('aria-hidden', 'true');
    expect(row).not.toHaveAttribute('data-long');
  });

  it('prints the symbol, the word and the share for a short sky word', () => {
    render(<HeatSkyRow sky={{ sky: 'CLEAR', short: '9 in 10' }} />);
    expect(screen.getByTestId('wf-heat-sky-word')).toHaveTextContent('Clear');
    expect(screen.getByTestId('wf-heat-sky-share')).toHaveTextContent('9 in 10');
    expect(screen.getByTestId('wf-heat-sky').querySelector('svg')).toHaveAttribute('data-sky', 'CLEAR');
    expect(screen.getByTestId('wf-heat-sky')).not.toHaveAttribute('data-long');
  });

  it('marks a sky word of ten characters or more as long, so the narrowest cards drop its share', () => {
    render(<HeatSkyRow sky={{ sky: 'HIGH_CLOUD', short: '2 of 3' }} />);
    expect(screen.getByTestId('wf-heat-sky')).toHaveAttribute('data-long', 'true');
  });

  it('does not mark a shorter sky word as long', () => {
    render(<HeatSkyRow sky={{ sky: 'CLOUDY', short: '1 of 2' }} />);
    expect(screen.getByTestId('wf-heat-sky')).not.toHaveAttribute('data-long');
  });
});
