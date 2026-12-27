/**
 * `MapEmptyPills` in isolation (code-quality-plan.md §4.1, Phase 2f-1): each pill, each gate.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import MapEmptyPills from '../components/map/MapEmptyPills.jsx';

function props(overrides = {}) {
  return {
    noForecastLineShown: false,
    hideDayCard: false,
    hidesOnlyForecast: false,
    heatOffered: true,
    placesCount: 3,
    ...overrides,
  };
}

describe('MapEmptyPills "no forecast"', () => {
  it('shows the plain sentence', () => {
    const { container } = render(<MapEmptyPills {...props({ noForecastLineShown: true })} />);
    expect(screen.getByTestId('wf-map-no-forecast')).toHaveTextContent('No forecast to show.');
    expect(screen.getByTestId('wf-map-no-forecast').className).toBe('wf-map-key');
    expect(container.querySelector('.wf-map-empty-low')).toBeNull();
  });

  it('uses the low, wrapped pill and the wildlife sentence when only forecast rows are hidden', () => {
    const { container } = render(
      <MapEmptyPills {...props({ noForecastLineShown: true, hidesOnlyForecast: true })} />,
    );
    expect(screen.getByTestId('wf-map-no-forecast'))
      .toHaveTextContent('Wildlife hides still carry a comfort forecast.');
    expect(screen.getByTestId('wf-map-no-forecast').className).toContain('wf-map-key-wrap');
    expect(container.querySelector('.wf-map-empty-low')).not.toBeNull();
  });

  it('is hidden without the line, and while a day card is up', () => {
    const { rerender } = render(<MapEmptyPills {...props()} />);
    expect(screen.queryByTestId('wf-map-no-forecast')).toBeNull();
    rerender(<MapEmptyPills {...props({ noForecastLineShown: true, hideDayCard: true })} />);
    expect(screen.queryByTestId('wf-map-no-forecast')).toBeNull();
  });
});

describe('MapEmptyPills "no places"', () => {
  it('shows when no field is offered but places exist', () => {
    render(<MapEmptyPills {...props({ heatOffered: false })} />);
    expect(screen.getByTestId('wf-map-no-places')).toHaveTextContent('No places to draw on the map yet');
  });

  it('is hidden by each gate', () => {
    const { rerender } = render(<MapEmptyPills {...props({ heatOffered: true })} />);
    expect(screen.queryByTestId('wf-map-no-places')).toBeNull();
    rerender(<MapEmptyPills {...props({ heatOffered: false, placesCount: 0 })} />);
    expect(screen.queryByTestId('wf-map-no-places')).toBeNull();
    rerender(<MapEmptyPills {...props({ heatOffered: false, hideDayCard: true })} />);
    expect(screen.queryByTestId('wf-map-no-places')).toBeNull();
  });

  it('never stacks on the no-forecast pill', () => {
    render(<MapEmptyPills {...props({ heatOffered: false, noForecastLineShown: true })} />);
    expect(screen.getByTestId('wf-map-no-forecast')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-no-places')).toBeNull();
  });
});
