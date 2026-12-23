/**
 * "Why it's the best bet" in the place card's body (Fell F5g), on the docked panel and the phone card: the section
 * appears only for the place the served pick names, holding one "why": the place's own write-up, else the region gloss
 * under its region kicker (ux-findings-plan.md F6), and never for a null (Lite), region-only or other-place pick.
 *
 * What breaks if these fail: the section shows on a place the server did not pick, a Lite reader sees a best bet the
 * client derived, a region's read prints over a place's own write-up and contradicts it, a blank summary prints an empty
 * paragraph, or the route to the four-day sheet is lost with the reason button.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { buildScoreIndex } from '../utils/locationSheet.js';
import { buildRegionGlossIndex } from '../utils/mapCallout.js';
import {
  LOCATION, OTHER, SUNSET_EVENT, TODAY, makeMap, scoreRow,
} from './placePanelKit.jsx';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import MapCallout from '../components/map/MapCallout.jsx';
import { openFullView } from './sheetKit.js';

const scoreIndex = buildScoreIndex([scoreRow()]);
const regionGlossIndex = buildRegionGlossIndex([{
  date: TODAY,
  eventSummaries: [{
    targetType: 'SUNSET',
    regions: [{ regionName: 'North East', glossHeadline: 'Clear', glossDetail: 'A settled coastal evening.' }],
  }],
}]);
const PICK = {
  kind: 'best', regionName: 'North East', headline: 'North East has the best sky.', detail: 'x',
  locationName: 'Bamburgh', locationId: 7,
};

beforeEach(() => { currentMap = makeMap(); });
afterEach(() => {
  currentMap = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

const panelProps = (props) => ({
  location: LOCATION, event: SUNSET_EVENT, rating: 4, ratingKnown: true, scoreIndex, regionGlossIndex, ...props,
});

async function mountPanel(props = {}) {
  await act(async () => { render(<MapPlacePanel {...panelProps(props)} />); });
}

const OWN = 'A warm, layered sky with a clean sea horizon.';
const GLOSS = 'North East overall · A settled coastal evening.';
const noSummary = (summary = null) => buildScoreIndex([scoreRow({ summary })]);

describe('"Why it\'s the best bet" on the docked panel', () => {
  it('shows the place\'s own write-up alone when there is a region gloss too, under its own heading', async () => {
    await mountPanel({ pick: PICK });
    const section = screen.getByTestId('map-callout-bestbet');
    expect(screen.getByTestId('map-callout-bestbet-head')).toHaveTextContent('Why it’s the best bet');
    expect(section).toHaveAccessibleName('Why it’s the best bet');
    expect(screen.getByTestId('map-callout-bestbet-why')).toHaveTextContent(OWN);
    expect(screen.queryByTestId('map-callout-bestbet-gloss')).toBeNull();
    expect(section).not.toHaveTextContent('A settled coastal evening.');
  });

  it.each([
    ['no summary at all', null],
    ['an empty summary', ''],
    ['a whitespace-only summary', '   \n '],
  ])('shows the region gloss with its kicker for %s', async (_name, summary) => {
    await mountPanel({ pick: PICK, scoreIndex: noSummary(summary) });
    expect(screen.getByTestId('map-callout-bestbet-gloss').textContent).toBe(GLOSS);
    expect(screen.queryByTestId('map-callout-bestbet-why')).toBeNull();
  });

  it('shows the write-up alone with no gloss', async () => {
    await mountPanel({ pick: PICK, regionGlossIndex: null });
    expect(screen.queryByTestId('map-callout-bestbet-gloss')).toBeNull();
    expect(screen.getByTestId('map-callout-bestbet-why').textContent).toBe(OWN);
  });

  it.each([
    ['no write-up', null],
    ['a blank write-up', '  '],
  ])('has no section for the pick place with %s and no gloss', async (_name, summary) => {
    await mountPanel({ pick: PICK, scoreIndex: noSummary(summary), regionGlossIndex: null });
    expect(screen.queryByTestId('map-callout-bestbet')).toBeNull();
  });

  it('gives a place that is not the pick the region gloss for a blank summary, in the reason button', async () => {
    await mountPanel({ scoreIndex: noSummary('   ') });
    expect(screen.queryByTestId('map-callout-bestbet')).toBeNull();
    expect(screen.getByTestId('map-callout-reason-region')).toHaveTextContent('North East overall');
    expect(screen.getByTestId('map-callout-reason')).toHaveTextContent('A settled coastal evening.');
  });

  it('heads an "also" pick "Why it\'s also good" and shows its one write-up', async () => {
    await mountPanel({ pick: { ...PICK, kind: 'also' } });
    expect(screen.getByTestId('map-callout-bestbet-head')).toHaveTextContent('Why it’s also good');
    expect(screen.getByTestId('map-callout-bestbet-why')).toHaveTextContent(OWN);
    expect(screen.queryByTestId('map-callout-bestbet-gloss')).toBeNull();
  });

  it('prints one "why", not two: the generic reason button is replaced by a plain Four days here route', async () => {
    const onOpenSheet = vi.fn();
    await mountPanel({ pick: PICK, onOpenSheet });
    expect(screen.queryByTestId('map-callout-reason')).toBeNull();
    expect(screen.getAllByText('A warm, layered sky with a clean sea horizon.')).toHaveLength(1);
    const route = screen.getByTestId('map-callout-four-days');
    expect(route).toHaveTextContent('Four days here');
    fireEvent.click(route);
    expect(onOpenSheet).toHaveBeenCalledTimes(1);
  });

  it('matches by id, else by name', async () => {
    await mountPanel({ pick: { ...PICK, locationId: null } });
    expect(screen.getByTestId('map-callout-bestbet')).toBeInTheDocument();
  });

  it.each([
    ['no pick (a Lite reader, an away origin that scoped it out)', null],
    ['a pick that names a region only', { ...PICK, locationName: null, locationId: null }],
    ['a pick that names another place', { ...PICK, locationName: OTHER.name, locationId: OTHER.id }],
  ])('has no section for %s, and keeps the ordinary reason button', async (_name, pick) => {
    await mountPanel({ pick });
    expect(screen.queryByTestId('map-callout-bestbet')).toBeNull();
    expect(screen.getByTestId('map-callout-reason')).toHaveTextContent('A warm, layered sky');
  });
});

describe('"Why it\'s the best bet" on the phone card', () => {
  it('opens with the best place when the reader opens it', async () => {
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 286 });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 260 });
    try {
      await act(async () => { render(<MapCallout {...panelProps({ pick: PICK })} />); });
      openFullView();
      expect(screen.getByTestId('map-callout')).toHaveAttribute('data-variant', 'card');
      expect(screen.getByTestId('map-callout-bestbet-head')).toHaveTextContent('Why it’s the best bet');
      expect(screen.getByTestId('map-callout-bestbet-why')).toBeInTheDocument();
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', width);
      else delete HTMLElement.prototype.offsetWidth;
      if (height) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', height);
      else delete HTMLElement.prototype.offsetHeight;
    }
  });
});
