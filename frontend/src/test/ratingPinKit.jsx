/**
 * Shared set-up for the rating block and place-body pins: a place, a past and a live window, a fake Leaflet map, the
 * rating routes behind a mocked `apiClient`, and a host that mounts the phone card or the docked panel over the REAL
 * `useOutcomeRatings`. Each suite declares its own `vi.mock` calls (they are hoisted per file) and hands the mocked
 * module in.
 */
import React from 'react';
import PropTypes from 'prop-types';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import apiClient from '../api/axiosClient.js';
import MapCallout from '../components/map/MapCallout.jsx';
import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import { useOutcomeRatings } from '../hooks/useOutcomeRatings.js';
import { setRewind } from '../utils/rewind.js';
import { openFullView } from './sheetKit.js';

const world = vi.hoisted(() => ({ map: null }));
vi.mock('react-leaflet', () => ({ useMap: () => world.map }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn(), put: vi.fn() } }));

export const NOW = new Date('2026-06-15T10:00:00Z');
export const TODAY = '2026-06-15';
export const YESTERDAY = '2026-06-14';
export const RATINGS_PATH = '/api/outcome/ratings';
export const SURFACES = ['callout', 'panel'];

const row = (date) => [date, {
  sunrise: { solarEventTime: `${date}T03:30:00` },
  sunset: { solarEventTime: `${date}T20:10:00` },
}];

export const PLACE = {
  id: 7,
  name: 'Bamburgh',
  lat: 55.6,
  lon: -1.7,
  regionName: 'North East',
  bortleClass: 3,
  tideType: ['HIGH'],
  locationType: ['SEASCAPE'],
  forecastsByDate: new Map([row(YESTERDAY), row(TODAY)]),
};
export const OTHER_PLACE = { ...PLACE, id: 8, name: 'Dunstanburgh' };

/** An EV row for one window. */
export function windowRow(date, eventType, past) {
  return {
    id: `solar:${date}:${eventType}`,
    kind: 'solar',
    eventType,
    date,
    past,
    served: false,
    label: `${date} ${eventType}`,
    dayLabel: date === TODAY ? 'Today' : 'Yesterday',
    time: eventType === 'SUNSET' ? '21:10' : '04:30',
    badges: [],
  };
}
export const PAST = windowRow(YESTERDAY, 'SUNSET', true);
export const PAST_SUNRISE = windowRow(YESTERDAY, 'SUNRISE', true);
export const LIVE = windowRow(TODAY, 'SUNSET', false);

/** A rating row as the server sends it. */
export function served(overrides = {}) {
  return {
    locationId: 7, eventDate: YESTERDAY, eventType: 'SUNSET', rating: 3, updatedAt: `${YESTERDAY}T21:00:00Z`,
    ...overrides,
  };
}

/** The mocked client every rating request goes through. */
export const api = apiClient;

/** A fixed clock and a fresh map for every test, and nothing left behind. */
export function ratingWorld() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    world.map = fakeMap();
  });
  afterEach(() => {
    setRewind(null);
    vi.useRealTimers();
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });
}

/** A map that answers only what the two surfaces ask of it. */
function fakeMap() {
  const frame = document.body.appendChild(document.createElement('div'));
  const inner = frame.appendChild(document.createElement('div'));
  Object.defineProperty(inner, 'offsetWidth', { value: 900, configurable: true });
  const noop = () => {};
  return Object.assign(Object.fromEntries(['on', 'off', 'panBy', 'panInside', 'flyTo'].map((k) => [k, noop])), {
    getZoom: () => 9,
    getSize: () => ({ x: 900, y: 600 }),
    getContainer: () => inner,
    latLngToContainerPoint: () => ({ x: 320, y: 240 }),
  });
}

/** A promise the test settles by hand. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, no) => { resolve = ok; reject = no; });
  return { promise, resolve, reject };
}

/**
 * The rating routes behind the mocked `apiClient`. `server.mine` is what the range read answers; `server.puts` holds
 * one deferred per PUT, in order, settled by {@link landPut} or {@link refusePut}.
 */
export function ratingServer(apiClient, { mine = [], all = null, failLoad = false } = {}) {
  const server = { puts: [], mine };
  apiClient.get.mockImplementation((path) => {
    if (path === `${RATINGS_PATH}/all`) {
      return Promise.resolve({ data: all ?? { eventTime: null, forecastRunAt: null, ratings: [] } });
    }
    return failLoad ? Promise.reject(new Error('down')) : Promise.resolve({ data: server.mine });
  });
  apiClient.put.mockImplementation((path, body) => {
    const call = { ...deferred(), path, body };
    server.puts.push(call);
    return call.promise;
  });
  return server;
}

/** Answers the PUT at `index` the way the server does: the stored row. */
export async function landPut(server, index = 0) {
  const { body, resolve } = server.puts[index];
  const stored = { ...body, updatedAt: `${TODAY}T10:00:00Z` };
  if (stored.seen == null) delete stored.seen;
  await act(async () => { resolve({ data: stored }); });
}

/** Refuses the PUT at `index` (403, as for a lapsed account). */
export async function refusePut(server, index = 0) {
  await act(async () => { server.puts[index].reject(Object.assign(new Error('refused'), { response: { status: 403 } })); });
}

/** The phone card or the docked panel, over the real ratings hook. */
export function Surface({
  surface, location = PLACE, event = PAST, userRole = null, rewound = false,
}) {
  const ratings = useOutcomeRatings({
    role: userRole, rewound, from: YESTERDAY, to: TODAY,
  });
  const Card = surface === 'panel' ? MapPlacePanel : MapCallout;
  return <Card location={location} event={event} rating={4} userRole={userRole} ratings={ratings} />;
}
Surface.propTypes = {
  surface: PropTypes.oneOf(SURFACES).isRequired,
  location: PropTypes.object,
  event: PropTypes.object,
  userRole: PropTypes.string,
  rewound: PropTypes.bool,
};

/** Flushes the reads a mount or a press started, and opens the phone card's full view. */
export async function settle() {
  await act(async () => {});
  openFullView();
}

export const block = () => screen.queryByTestId('outcome-rating-block');
export const stars = () => screen.getAllByTestId('outcome-rating-star');
export const notSeen = () => screen.getByTestId('outcome-rating-not-seen');
export const change = () => screen.getByTestId('outcome-rating-change');
export const chip = (tag) => screen.getAllByTestId('outcome-rating-seen-chip').find((el) => el.dataset.tag === tag);
export const press = async (node) => { await act(async () => { fireEvent.click(node); }); };

const flag = (node, name, letter) => (node.hasAttribute(name) ? `${letter}=${node.getAttribute(name)}` : null);
const control = (node) => [
  node.textContent,
  flag(node, 'aria-pressed', 'p'),
  flag(node, 'aria-disabled', 'd'),
  flag(node, 'data-selected', 'sel'),
].filter((part) => part !== null).join(' ');

/** What the block shows, one short line per thing, the admin box left out. */
export function describeBlock() {
  const root = block();
  if (!root) return null;
  return [...root.children].filter((el) => !el.classList.contains('wf-adm')).map((el) => {
    const buttons = [...el.querySelectorAll('button')];
    const own = el.tagName === 'BUTTON' ? control(el) : null;
    const words = own ?? (buttons.length ? buttons.map(control).join(' | ') : el.textContent);
    return `${el.tagName.toLowerCase()}.${el.className}${el.getAttribute('role') ? `[${el.getAttribute('role')}]` : ''}: ${words}`;
  }).concat(`state=${root.dataset.state} kind=${root.dataset.kind} admin=${root.querySelector('.wf-adm') ? 'yes' : 'no'}`);
}
