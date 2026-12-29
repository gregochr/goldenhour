import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { fireEvent } from '@testing-library/react';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import MapLabels from './mapLabelsHost.jsx';
import {
  chips, isHidden as hidden, makeStubMap, renderLabels, setupFrameHarness, spot,
} from './mapLabelsKit.js';

/**
 * A ruled-out place as the label layer draws it (stood-down-is-poor-plan.md §3 C2): the ordinary chip pass, the
 * ordinary Poor label, no star and no cause line.
 */

const h = setupFrameHarness();
afterEach(() => { currentMap = null; });

const ruled = (name, over = {}) => spot(name, 55.0, -1.4, { rating: null, ruledOut: true, ...over });
const mount = (props = {}) => renderLabels(h, <MapLabels spots={[]} {...props} />);
const makeMap = () => makeStubMap({ zoom: 12 });

describe('a ruled-out place label', () => {
  it('is an ordinary chip reading Poor, with the Poor mark and no star', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [ruled('Tynemouth')] });

    const [label] = chips();
    expect(label).toHaveClass('wf-maplab-chip', 'wf-plabel');
    expect(label).toHaveAttribute('data-mark', 'poor');
    expect(label).toHaveAttribute('aria-label', 'Tynemouth, Poor');
    expect(label).not.toHaveAttribute('data-rating');
    expect(label.querySelector('.wf-maplab-chip-r')).toBeNull();
    expect(label).toHaveTextContent(/^Tynemouth\s*$/);
    expect(hidden(label)).toBe(false);
  });

  it('reports a press as onSelect(name)', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const onSelect = vi.fn();
    await mount({ spots: [ruled('Tynemouth')], onSelect });
    fireEvent.click(chips()[0]);
    expect(onSelect).toHaveBeenCalledWith('Tynemouth');
  });

  it('keeps the selected ruled-out place labelled and marked selected', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [ruled('Tynemouth')], selectedName: 'Tynemouth' });
    expect(chips()).toHaveLength(1);
    expect(chips()[0]).toHaveAttribute('data-selected', 'true');
  });

  it('says "Poor" in its tooltip', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [ruled('Tynemouth')], eventLabel: 'Sunset 16:00' });
    fireEvent.pointerEnter(chips()[0], { pointerType: 'mouse', clientX: 10, clientY: 10 });
    expect(document.body).toHaveTextContent('Sunset 16:00 · Poor');
  });
});
