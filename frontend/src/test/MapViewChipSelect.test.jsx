/**
 * A Map tab chip click (map-tab-v2-plan.md §3 P8) is wired to `selectMapLocation`, and this file
 * pins what that function does — which is now exactly one thing: set `selectedLocationName`.
 *
 * <p>⚠️ It used to do two more, and both are gone. Through P8 it opened the marker's own Leaflet
 * popup; P9 removed the popup from the tab entirely (`MapCallout` reads `selectedLocationName`
 * reactively and needs no imperative nudge). And until clustering was deleted it called the cluster
 * group's `zoomToShowLayer` to reveal a marker folded into a bubble — justified here, and in the
 * source, as a prerequisite for the selection ring landing on a visible point. That justification
 * was false from P9 onward: `MapCallout` anchors off the location's own coordinates
 * (`latLngToContainerPoint`), never a marker ref. With `disableClusteringAtZoom` at 13, its real
 * effect was to jump the camera on EVERY chip click below street level, to reveal a marker the tab
 * does not paint.
 *
 * <p>So the two tests that pinned the reveal are deleted rather than inverted — there is no
 * behaviour left to assert, only its absence, which the surviving tests cover: the selection lands,
 * and no popup is opened from any path.
 *
 * `MapLabels.jsx` is mocked to a probe button — its own placement/measurement behaviour is
 * `MapLabels.test.jsx`'s job; this file is only about what `onSelect` does once MapView receives
 * it, which needs no real DOM measurement to exercise.
 */
import './mapViewQuietMocks.jsx';
import {
  screenFindProbe, renderSpotMap,
} from './mapViewSpotMocks.jsx';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { fireEvent, screen } from '@testing-library/react';

/** The probe: a button that calls the exact `onSelect` MapView hands `MapLabels`, plus a readout of
 * the `selectedName` prop so a test can prove the selection landed WITHOUT needing a popup to have
 * opened (map-tab-v2-plan.md §3 P9 — there is no popup left on this tab to open). */
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => (
    <div>
      <button type="button" data-testid="probe-chip" onClick={() => props.onSelect('Bamburgh-0')}>
        chip
      </button>
      <span data-testid="probe-selected">{props.selectedName ?? ''}</span>
    </div>
  ),
}));

vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

import MapView from '../components/MapView.jsx';

const renderMap = (props) => renderSpotMap(MapView, props);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('MapView — what a chip click does (map-tab-v2-plan.md §3 P8 review, P9 update)', () => {
  it('selects the location, and that is the whole of it', async () => {
    await renderMap();
    fireEvent.click(await screenFindProbe());
    expect(screen.getByTestId('probe-selected')).toHaveTextContent('Bamburgh-0');
  });
});

