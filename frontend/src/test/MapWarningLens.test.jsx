/**
 * The warning lens's strip as a component (weather-warnings-plan.md section 16.6, WW3): the chip, the counts, the ✕, and
 * the stale line it prints where no chips row does.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import MapWarningLens from '../components/map/MapWarningLens.jsx';
import { warning } from './warningsFixture.js';

const W = warning({
  warningId: 'w',
  weatherTypes: ['RAIN'],
  locationIds: [1, 2, 3],
  regions: [{ id: 10, name: 'North East', placeCount: 2 }],
});

const draw = (props = {}) => {
  const onClear = vi.fn();
  render(<MapWarningLens warning={W} applies showStale={false} onClear={onClear} {...props} />);
  return { onClear };
};

describe('MapWarningLens', () => {
  it('is the chip, the count and the ✕ in one row', () => {
    draw();
    const strip = screen.getByTestId('map-warn-lens');
    expect(within(strip).getByTestId('warning-chip')).toHaveTextContent('Yellow warning of rain');
    expect(screen.getByTestId('map-warn-lens-text')).toHaveTextContent('3 places inside');
    expect(screen.getByTestId('map-warn-lens-clear')).toHaveAccessibleName("Dismiss the warning's places");
  });

  it('the ✕ stops it', () => {
    const { onClear } = draw();
    fireEvent.click(screen.getByTestId('map-warn-lens-clear'));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('adds the region\'s served count and the filters\' hidden count, in that order', () => {
    draw({ regionId: 10, hidden: 4 });
    expect(screen.getByTestId('map-warn-lens-text'))
      .toHaveTextContent('3 places inside · 2 in North East · 4 hidden by filters');
  });

  it('says so when the warning is not in force at the window on screen', () => {
    draw({ applies: false, regionId: 10, hidden: 4 });
    expect(screen.getByTestId('map-warn-lens-text')).toHaveTextContent(/^Not in force at this sunrise or sunset$/);
  });

  it('says the feed is stale only when no chips row does, and never prints a footer of its own', () => {
    draw({ showStale: true });
    expect(within(screen.getByTestId('map-warn-lens')).getByTestId('warning-stale')).toBeInTheDocument();
    expect(screen.queryByTestId('warning-attribution')).toBeNull();
    expect(screen.queryByTestId('warning-footer')).toBeNull();
  });

  it('prints no stale line otherwise: the credit bar carries the licence line', () => {
    draw({ showStale: false });
    expect(screen.queryByTestId('warning-stale')).toBeNull();
    expect(screen.queryByTestId('warning-attribution')).toBeNull();
  });

  it('draws no polygon, outline or shading: the level colour is on the chip alone', () => {
    draw();
    const strip = screen.getByTestId('map-warn-lens');
    const coloured = [...strip.querySelectorAll('*')].filter((el) => /bg-\[#/.test(String(el.className)));
    expect(coloured).toHaveLength(1);
    expect(coloured[0]).toHaveAttribute('data-testid', 'warning-chip');
  });

  it('is a programmatic-only focus target, so the press that turned it on can move focus here', () => {
    draw();
    expect(screen.getByTestId('map-warn-lens')).toHaveAttribute('tabindex', '-1');
  });
});
