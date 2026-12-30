/**
 * "Other places to park" on the place card (parking-spots-plan "The place card"), through both of the card's
 * parents: the docked panel and the phone's sheet. Places are invented.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../api/locationNotesApi.js', () => ({
  fetchLocationNote: vi.fn(), saveLocationNote: vi.fn(), removeLocationNote: vi.fn(),
}));

import { makeMap, stubResizeObserver } from './parkingCardKit.js';
import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import MapCallout from '../components/map/MapCallout.jsx';
import { fetchLocationNote } from '../api/locationNotesApi.js';
import PlaceParking from '../components/map/place/PlaceParking.jsx';
import { resetMapsAppForTests, setMapsApp } from '../utils/mapsApp.js';

const DATE = '2026-06-15';
const LIVE = {
  id: `solar:${DATE}:SUNSET`, kind: 'solar', eventType: 'SUNSET', date: DATE, label: 'Tonight sunset', time: '21:10',
  badges: [],
};
const SPOTS = [
  {
    name: 'Example Castle lay-by', lat: 54.571, lon: -3.171, whenToUse: 'When the main one is full', walkMinutes: 8,
  },
  { name: 'Example Bay car park', lat: 54.56, lon: -3.16, whenToUse: null, walkMinutes: null },
];
const PLACE = {
  id: 7, name: 'Example Farm shore', lat: 54.57, lon: -3.17, locationType: ['SEASCAPE'], parkingSpots: SPOTS,
};

beforeEach(() => {
  currentMap = makeMap();
  fetchLocationNote.mockResolvedValue({ note: null });
  stubResizeObserver();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

async function mount(Card, props = {}) {
  await act(async () => {
    render(<Card location={PLACE} event={LIVE} rating={4} ratingKnown scoresKnown {...props} />);
  });
}

const block = () => screen.queryByTestId('map-callout-parking');

describe('the docked panel', () => {
  it('lists each spot with its name, when to use it, the walk and a link to that spot', async () => {
    await mount(MapPlacePanel);
    expect(block()).toHaveAccessibleName('Other places to park');
    const [first, second] = within(block()).getAllByTestId('map-callout-parking-row');
    expect(first).toHaveTextContent('Example Castle lay-byWhen the main one is full8 min walkDirections');
    expect(second).toHaveTextContent(/^Example Bay car parkDirections$/);
    const link = within(first).getByRole('link', { name: 'Directions to Example Castle lay-by. Opens maps in a new tab.' });
    expect(link).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=54.571,-3.171');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveClass('wf-btn', 'wf-btn--quiet');
    expect(link).toHaveTextContent(/^Directions$/);
  });

  it.each(['LITE_USER', 'PRO_USER'])('is there for %s', async (role) => {
    await mount(MapPlacePanel, { userRole: role });
    expect(block()).toBeInTheDocument();
  });

  it('leaves one primary button on the card: the amber go action', async () => {
    await mount(MapPlacePanel);
    const panel = screen.getByTestId('map-callout');
    expect(panel.querySelectorAll('.wf-btn--primary, .wf-btn--go')).toHaveLength(1);
    expect(within(block()).queryAllByRole('button')).toHaveLength(0);
  });

  it('sits directly above the admin\'s "Getting there", which stays last', async () => {
    fetchLocationNote.mockResolvedValue({ note: { accessText: 'By the invented stile.' } });
    await mount(MapPlacePanel, { userRole: 'ADMIN' });
    const access = await screen.findByTestId('map-callout-access-slot');
    expect(block().nextElementSibling).toBe(access);
  });

  it.each([
    ['no other spots', { location: { ...PLACE, parkingSpots: [] } }],
    ['a record from before the field', { location: { ...PLACE, parkingSpots: undefined } }],
    ['a past window', { event: { ...LIVE, past: true } }],
  ])('draws nothing with %s', async (_, props) => {
    await mount(MapPlacePanel, props);
    expect(screen.getByTestId('map-callout')).toBeInTheDocument();
    expect(block()).toBeNull();
    expect(screen.queryByText('Other places to park')).toBeNull();
  });
});

describe('the phone sheet', () => {
  it('keeps the spots out of the first view and shows them in the full one', async () => {
    await mount(MapCallout);
    expect(block()).toBeNull();
    fireEvent.click(screen.getByTestId('map-sheet-more'));
    expect(screen.getByTestId('map-sheet-rest')).toContainElement(block());
    fireEvent.click(screen.getByTestId('map-sheet-more'));
    expect(block()).toBeNull();
  });
});

describe('a recorded walk of 0', () => {
  it('shows no walk text', () => {
    render(<PlaceParking spots={[{ ...SPOTS[0], walkMinutes: 0 }]} />);
    expect(screen.getByTestId('map-callout-parking-row'))
      .toHaveTextContent('Example Castle lay-byWhen the main one is fullDirections');
    expect(screen.queryByText(/min walk/)).toBeNull();
  });
});

describe('a walk of an hour or more', () => {
  it('is worded in hours, as a drive is', () => {
    render(<PlaceParking spots={[{ ...SPOTS[0], walkMinutes: 75 }, { ...SPOTS[1], walkMinutes: 180 }]} />);
    const [first, second] = screen.getAllByTestId('map-callout-parking-row');
    expect(first).toHaveTextContent('1h 15min walk');
    expect(second).toHaveTextContent('3h walk');
  });
});

describe('the maps app setting', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    resetMapsAppForTests();
  });

  it('opens the Maps app from a spot on an iPhone, with no target', () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)');
    setMapsApp('apple');
    render(<PlaceParking spots={SPOTS} />);
    const link = screen.getByRole('link', { name: 'Directions to Example Castle lay-by. Opens the Maps app.' });
    expect(link).toHaveAttribute('href', 'maps://?daddr=54.571,-3.171&dirflg=d');
    expect(link).not.toHaveAttribute('target');
    expect(link).not.toHaveAttribute('rel');
  });

  it('changes a spot\'s link already on screen, without a remount', () => {
    setMapsApp('google');
    render(<PlaceParking spots={SPOTS} />);
    const link = screen.getByRole('link', { name: 'Directions to Example Castle lay-by. Opens maps in a new tab.' });
    expect(link).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=54.571,-3.171');
    act(() => setMapsApp('apple'));
    expect(link).toHaveAttribute('href', 'https://maps.apple.com/?daddr=54.571,-3.171&dirflg=d');
  });
});
