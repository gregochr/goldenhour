/**
 * Before any place or date is served, `MapView` draws its one-line empty state. The hooks above that early return run on
 * the same render, with no heat input either (mapview-split-plan.md D2).
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import './mapViewMocks.jsx';

import MapView from '../components/MapView.jsx';

describe('MapView — nothing served yet', () => {
  it('says there is no forecast data', () => {
    render(<MapView locations={[]} />);

    expect(screen.getByText('No forecast data available.')).toBeInTheDocument();
  });
});
