/**
 * The label layer measures its chips from the DOM, so a font that lands after the first paint must measure them again
 * (lit-end-labels-plan.md §4.10: the Worth it and Standout names are 700).
 */
import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { act } from '@testing-library/react';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import MapLabels from './mapLabelsHost.jsx';
import {
  makeStubMap, renderLabels, setupFrameHarness, spot,
} from './mapLabelsKit.js';

const h = setupFrameHarness();
afterEach(() => { currentMap = null; delete document.fonts; });

describe('the label layer and the web fonts', () => {
  it('paints again once the fonts have loaded', async () => {
    let loaded;
    Object.defineProperty(document, 'fonts', {
      configurable: true, value: { status: 'loading', ready: new Promise((resolve) => { loaded = resolve; }) },
    });
    h.measure(60, 14);
    currentMap = makeStubMap({ zoom: 12 });
    await renderLabels(h, <MapLabels spots={[spot('Bamburgh', 55.6, -1.7, { rating: 4 })]} />);
    const reads = vi.spyOn(currentMap, 'getSize');

    expect(reads).not.toHaveBeenCalled();
    await act(async () => { loaded(); });

    expect(reads).toHaveBeenCalled();
  });
});
