/** Shared set-up for the window and region panel pin suites: the served shapes and a render helper. */
import React from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';

export const EVENT = {
  id: 'solar:2026-01-15:SUNSET', kind: 'solar', date: '2026-01-15', eventType: 'SUNSET',
  label: 'Tonight sunset', time: '20:28', confidence: 'high', pickKind: 'best', pickRegion: 'The Lakes',
};

export const regionRow = (name, extra = {}) => ({
  name, tier: 'WORTH_IT', verdictLabel: 'Worth it', meanRating: 4.2, bestRating: 5,
  driveMinutes: 95, driveLabel: '1h 35min', placeCount: 9, atFourPlus: 4, ...extra,
});

export const SHAPED_SOME = regionRow('Northumberland', {
  shaped: true, hasPicks: true, outsideCount: 3, driveLabel: null,
});

export const spot = (id, name, extra = {}) => ({
  id, name, rating: 4, driveLabel: '40 min', leaveTime: '15:21', leaveDayWord: null,
  tideTier: null, tideShortfall: null, ...extra,
});

export const outsidePlace = (id, subRegionName = 'Coast', subRegionId = 7) => (
  { id, name: `Outside ${id}`, subRegionId, subRegionName }
);

export const picksOf = (extra = {}) => ({
  places: 6, allowedPlaces: 2, outsidePlaces: [], subRegions: [], pickedNames: ['Coast'], ...extra,
});

/** Renders `Panel` with stable spies; `again` re-renders with changed props, spies kept. */
export function renderWith(Panel, base, props = {}, wrapper = undefined) {
  const handlers = {
    onClose: vi.fn(), onBack: vi.fn(), onSelectRegion: vi.fn(), onZoomToRegion: vi.fn(), onSelectLocation: vi.fn(),
  };
  const element = (next) => <Panel {...base} {...handlers} {...next} />;
  const view = render(element(props), { wrapper });
  return { ...view, ...handlers, again: (next) => view.rerender(element(next)) };
}
