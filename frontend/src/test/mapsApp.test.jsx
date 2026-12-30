/**
 * Which maps app the directions buttons open: `utils/mapsApp.js`, the links `directionsUrl` builds, the Settings
 * control, and that a mounted place card changes with the choice.
 *
 * What breaks if these fail: an iPhone or Mac opens Google Maps (or an Android phone Apple's); a choice is lost or
 * ignored; a link carries more than coordinates; or a card already on screen keeps the old link.
 */
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MapPlaceActions from '../components/map/MapPlaceActions.jsx';
import DirectionsSection from '../components/settings/DirectionsSection.jsx';
import { directionsLink, directionsUrl } from '../utils/mapPlaceGo.js';
import {
  MAPS_APP_KEY, deviceMapsApp, getMapsApp, resetMapsAppForTests, setMapsApp, subscribeMapsApp,
} from '../utils/mapsApp.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36';

const APPLE_LINK = 'https://maps.apple.com/?daddr=54.57,-3.17&dirflg=d';
const APP_LINK = 'maps://?daddr=54.57,-3.17&dirflg=d';
const GOOGLE_LINK = 'https://www.google.com/maps/dir/?api=1&destination=54.57,-3.17';

const onDevice = (userAgent) => vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent);

beforeEach(() => {
  localStorage.clear();
  resetMapsAppForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetMapsAppForTests();
});

describe('the device default', () => {
  it.each([
    ['an iPhone', IPHONE, 'apple'],
    ['an iPad reporting itself as a Mac', MAC, 'apple'],
    ['an iPad', 'Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X)', 'apple'],
    ['a Mac', MAC, 'apple'],
    ['Android', ANDROID, 'google'],
    ['Windows', WINDOWS, 'google'],
    ['no userAgent', undefined, 'google'],
    ['an empty userAgent', '', 'google'],
  ])('is right on %s', (_name, userAgent, app) => {
    expect(deviceMapsApp(userAgent)).toBe(app);
  });

  it('is what is in force with nothing stored', () => {
    onDevice(IPHONE);
    expect(getMapsApp()).toBe('apple');
    expect(directionsUrl(54.57, -3.17)).toBe(APP_LINK);
  });
});

describe('what a directions link opens', () => {
  const inNewTab = (href) => ({
    href, target: '_blank', rel: 'noopener noreferrer', opens: 'Opens maps in a new tab.',
  });

  it.each([
    ['an iPhone', IPHONE],
    ['an iPad', 'Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X)'],
    ['an iPod', 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)'],
    ['a Mac (or an iPad reporting itself as one)', MAC],
  ])('is the app, with no target, for Apple Maps on %s', (_name, userAgent) => {
    onDevice(userAgent);
    setMapsApp('apple');
    expect(directionsLink(54.57, -3.17)).toStrictEqual({ href: APP_LINK, opens: 'Opens the Maps app.' });
  });

  it.each([
    ['Apple Maps on Android', ANDROID, 'apple', APPLE_LINK],
    ['Apple Maps on Windows', WINDOWS, 'apple', APPLE_LINK],
    ['Google Maps on an iPhone', IPHONE, 'google', GOOGLE_LINK],
    ['Google Maps on a Mac', MAC, 'google', GOOGLE_LINK],
  ])('is a web page in a new tab for %s', (_name, userAgent, app, href) => {
    onDevice(userAgent);
    setMapsApp(app);
    expect(directionsLink(54.57, -3.17)).toStrictEqual(inNewTab(href));
  });

  it('is a web page where there is no navigator', () => {
    setMapsApp('apple');
    vi.stubGlobal('navigator', undefined);
    expect(directionsUrl(54.57, -3.17)).toBe(APPLE_LINK);
    vi.unstubAllGlobals();
  });
});

describe('the stored choice', () => {
  it('wins over the device, both ways', () => {
    onDevice(IPHONE);
    localStorage.setItem(MAPS_APP_KEY, 'google');
    expect(directionsUrl(54.57, -3.17)).toBe(GOOGLE_LINK);
    onDevice(WINDOWS);
    localStorage.setItem(MAPS_APP_KEY, 'apple');
    expect(directionsUrl(54.57, -3.17)).toBe(APPLE_LINK);
  });

  it('is the default when the stored value is unknown', () => {
    onDevice(MAC);
    localStorage.setItem(MAPS_APP_KEY, 'waze');
    expect(getMapsApp()).toBe('apple');
  });

  it('is the default when storage cannot be read, and holds a press for the session when it cannot be written', () => {
    onDevice(WINDOWS);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(getMapsApp()).toBe('google');
    setMapsApp('apple');
    expect(getMapsApp()).toBe('apple');
  });

  it('ignores an unknown value', () => {
    setMapsApp('waze');
    expect(localStorage.getItem(MAPS_APP_KEY)).toBeNull();
  });

  it('tells subscribers of a change here or in another tab, and not after they leave', () => {
    const heard = vi.fn();
    const unsubscribe = subscribeMapsApp(heard);
    setMapsApp('apple');
    window.dispatchEvent(new StorageEvent('storage', { key: MAPS_APP_KEY }));
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'something.else' }));
    expect(heard).toHaveBeenCalledTimes(3);
    unsubscribe();
    setMapsApp('google');
    window.dispatchEvent(new StorageEvent('storage', { key: MAPS_APP_KEY }));
    expect(heard).toHaveBeenCalledTimes(3);
  });
});

describe('the Apple link', () => {
  it('carries only the coordinates: no origin, postcode or place name', () => {
    setMapsApp('apple');
    const href = directionsUrl(54.57, -3.17);
    expect(href).toBe(APPLE_LINK);
    expect(href).not.toMatch(/postcode|origin|saddr|home|[?&]q=/i);
  });
});

describe('a place card already on screen', () => {
  it('changes its link when the choice does, without a remount', () => {
    render(
      <MapPlaceActions
        className="wf-place-actions"
        location={{ id: 1, name: 'Example Point', lat: 54.57, lon: -3.17 }}
        onZoom={vi.fn()}
      />,
    );
    const link = screen.getByTestId('map-callout-go');
    expect(link).toHaveAttribute('href', GOOGLE_LINK);
    act(() => setMapsApp('apple'));
    expect(link).toHaveAttribute('href', APPLE_LINK);
    expect(link).toHaveAccessibleName('Directions, To Example Point. Opens maps in a new tab.');
  });
});

describe('a place card on an iPhone', () => {
  const card = () => render(
    <MapPlaceActions
      className="wf-place-actions"
      location={{ id: 1, name: 'Example Point', lat: 54.57, lon: -3.17 }}
      onZoom={vi.fn()}
    />,
  );

  it('links to the Maps app with no target, and says so', () => {
    onDevice(IPHONE);
    card();
    const link = screen.getByTestId('map-callout-go');
    expect(link).toHaveAttribute('href', APP_LINK);
    expect(link).not.toHaveAttribute('target');
    expect(link).not.toHaveAttribute('rel');
    expect(link).toHaveAccessibleName('Directions, To Example Point. Opens the Maps app.');
  });

  it('goes back to a new tab, on the card already drawn, when Google Maps is chosen', () => {
    onDevice(IPHONE);
    card();
    act(() => setMapsApp('google'));
    const link = screen.getByTestId('map-callout-go');
    expect(link).toHaveAttribute('href', GOOGLE_LINK);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});

describe('the Settings control', () => {
  const pressed = (name) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

  it('is a named group of two, showing the one in use, with its line of help', () => {
    onDevice(IPHONE);
    render(<DirectionsSection />);
    const group = screen.getByRole('group', { name: 'Directions' });
    // Wraps rather than clipping the second name on a narrow screen at large text.
    expect(group).toHaveClass('wf-seg', 'flex-wrap');
    expect(group.querySelectorAll('button.wf-seg-btn')).toHaveLength(2);
    expect(pressed('Apple Maps')).toBe('true');
    expect(pressed('Google Maps')).toBe('false');
    expect(screen.getByText('Used by the directions buttons on this device.')).toBeInTheDocument();
  });

  it('gives each button an equal share of the row', () => {
    render(<DirectionsSection />);
    screen.getAllByRole('button').forEach((button) => expect(button).toHaveClass('flex-1'));
  });

  it('saves a choice as pressed, by mouse and by keyboard', async () => {
    render(<DirectionsSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Apple Maps' }));
    expect(localStorage.getItem(MAPS_APP_KEY)).toBe('apple');
    expect(pressed('Apple Maps')).toBe('true');
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Google Maps' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(localStorage.getItem(MAPS_APP_KEY)).toBe('google');
    expect(pressed('Google Maps')).toBe('true');
  });
});
