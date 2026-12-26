/**
 * The `MapLabels` stub of the `MapView` suites that read which places are drawn. `MapLabels` needs a real Leaflet pane
 * to place a chip (its own test's job); what these suites read is the `spots` array `MapView` hands it: one spot per
 * place drawn on the map, whose `rating` becomes the chip's star. Import it before `MapView`.
 */
import React from 'react';
import { vi } from 'vitest';

const kit = vi.hoisted(() => ({ labelSpotsSeen: { last: null } }));

/** `last` is the `spots` the stub was last handed; reset it in `beforeEach`. */
export const labelSpotsSeen = kit.labelSpotsSeen;

vi.mock('../components/map/MapLabels.jsx', () => ({
  default: ({ spots }) => {
    kit.labelSpotsSeen.last = spots;
    return <div data-testid="map-labels-stub" />;
  },
}));
