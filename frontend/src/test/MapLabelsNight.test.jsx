/**
 * A 5 on a night window through the REAL label layer (night-words-plan.md N2 and N10): the kind on screen has to reach
 * both the chip and its hover card, or an aurora label turns gold and an astro one reads Standout.
 */
import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { fireEvent, screen } from '@testing-library/react';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import MapLabels from './mapLabelsHost.jsx';
import {
  chips, makeStubMap, MOUSE, renderLabels, setupFrameHarness, spot,
} from './mapLabelsKit.js';
import { STANDOUT_WORD, VERDICT_WORDS } from '../utils/verdictWords.js';

const h = setupFrameHarness();
afterEach(() => { currentMap = null; });

const SPOTS = [spot('Bamburgh', 55.6, -1.7, { rating: 5 })];
const WORTH_IT = VERDICT_WORDS.WORTH_IT;

async function mount(eventType) {
  h.measure(60, 14);
  currentMap = makeStubMap({ zoom: 12 });
  return renderLabels(h, <MapLabels spots={SPOTS} words eventType={eventType} eventLabel="Tonight" />);
}

describe.each([
  ['AURORA', 'standout', 'aurora', STANDOUT_WORD],
  ['ASTRO', 'worth-it', null, WORTH_IT],
])('a 5 on an %s window', (eventType, mark, night, said) => {
  it('draws the label in that window\'s mark', async () => {
    await mount(eventType);

    const [chip] = chips();
    expect(chip).toHaveAttribute('data-mark', mark);
    expect(chip.getAttribute('data-night')).toBe(night);
  });

  it('says that window\'s word on the hover card', async () => {
    await mount(eventType);

    fireEvent.pointerEnter(chips()[0], MOUSE);

    const tip = screen.getByTestId('map-label-tip');
    expect(tip).toHaveTextContent(said);
    if (said !== STANDOUT_WORD) expect(tip).not.toHaveTextContent(STANDOUT_WORD);
  });
});

describe('the window\'s kind changing on its own', () => {
  it('paints and measures the labels again, with the same spots', async () => {
    const view = await mount('ASTRO');
    expect(chips()[0]).toHaveAttribute('data-mark', 'worth-it');
    const reads = vi.spyOn(currentMap, 'getSize');

    view.rerender(<MapLabels spots={SPOTS} words eventType="AURORA" eventLabel="Tonight" />);
    await h.frames.flush();

    expect(reads).toHaveBeenCalled();
    expect(chips()[0]).toHaveAttribute('data-mark', 'standout');
    expect(chips()[0]).toHaveAttribute('data-night', 'aurora');
  });
});
