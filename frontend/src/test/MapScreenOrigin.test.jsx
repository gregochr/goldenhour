import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  cleanup, fireEvent, render, screen, within,
} from '@testing-library/react';
import MapScreenOrigin from '../components/shell/MapScreenOrigin.jsx';

/** The map view's origin chip and away-from-home button (shell-app-split-plan.md W8). */
const PHONE_CLASS = 'inline-flex h-11 w-11 flex-none items-center justify-center rounded-ctl border border-edge bg-surface tabular-nums text-xl leading-none text-ink hover:bg-chip focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
const AWAY = { baseName: 'Keswick' };
const title = (focus = vi.fn()) => ({ current: { focus } });
const draw = ({
  isMobile = false, origin = null, homePlace = 'Newcastle', setOrigin = vi.fn(), mapTitleRef = title(),
} = {}) => {
  const { container } = render(
    <MapScreenOrigin
      isMobile={isMobile}
      origin={origin}
      homePlace={homePlace}
      setOrigin={setOrigin}
      mapTitleRef={mapTitleRef}
    />,
  );
  return { container, setOrigin, mapTitleRef };
};
const chip = () => screen.getByTestId('map-screen-origin');
const home = () => screen.getByRole('button', { name: 'Plan from home again' });

afterEach(cleanup);

describe('MapScreenOrigin off the phone, at home', () => {
  it('names the home place and where drive times are measured from', () => {
    draw();
    expect(chip().textContent).toBe('Home · Newcastle · drive times from here');
  });

  it('is an inert span', () => {
    draw();
    expect(chip().tagName).toBe('SPAN');
  });

  it('carries the pane button and chip classes', () => {
    draw();
    expect(chip()).toHaveAttribute('class', 'wf-map-screen-btn wf-map-screen-origin tabular-nums');
  });

  it('shows the drive-time clause from the md breakpoint', () => {
    draw();
    expect(within(chip()).getByText('· drive times from here')).toHaveAttribute('class', 'hidden md:inline');
  });

  it('draws no home button', () => {
    draw();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names the home place for an origin with no base name', () => {
    draw({ origin: { baseName: null } });
    expect(chip().textContent).toBe('Home · Newcastle · drive times from here');
  });
});

describe('MapScreenOrigin off the phone, away', () => {
  it('names the base name in the chip', () => {
    draw({ origin: AWAY });
    expect(chip().textContent).toBe('From Keswick · drive times from here');
  });

  it('draws the home button in the pane button style', () => {
    draw({ origin: AWAY });
    expect(home()).toHaveAttribute('class', 'wf-map-screen-btn tabular-nums');
  });

  it('draws the home button as the glyph alone', () => {
    draw({ origin: AWAY });
    expect(home().textContent).toBe('⌂');
  });

  it('keeps the home button\'s test id', () => {
    draw({ origin: AWAY });
    expect(home()).toHaveAttribute('data-testid', 'map-screen-origin-home');
  });

  it('is a plain button', () => {
    draw({ origin: AWAY });
    expect(home()).toHaveAttribute('type', 'button');
  });

  it('hides the glyph from a screen reader', () => {
    draw({ origin: AWAY });
    expect(home().firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('names the base name when there is no home place', () => {
    draw({ origin: AWAY, homePlace: null });
    expect(chip().textContent).toBe('From Keswick · drive times from here');
  });
});

describe('MapScreenOrigin on the phone', () => {
  it('draws nothing at home', () => {
    expect(draw({ isMobile: true }).container.innerHTML).toBe('');
  });

  it('draws no chip when away', () => {
    draw({ isMobile: true, origin: AWAY });
    expect(screen.queryByTestId('map-screen-origin')).toBeNull();
  });

  it('draws the home button as a 44px icon button when away', () => {
    draw({ isMobile: true, origin: AWAY });
    expect(home()).toHaveAttribute('class', PHONE_CLASS);
  });

  it('draws the home button as the glyph alone', () => {
    draw({ isMobile: true, origin: AWAY });
    expect(home().textContent).toBe('⌂');
  });
});

describe('MapScreenOrigin home button', () => {
  it('focuses the title without scrolling', () => {
    const focus = vi.fn();
    draw({ origin: AWAY, mapTitleRef: title(focus) });
    fireEvent.click(home());
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it('clears the origin once', () => {
    const { setOrigin } = draw({ origin: AWAY });
    fireEvent.click(home());
    expect(setOrigin).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('focuses the title before it clears the origin', () => {
    const order = [];
    const setOrigin = vi.fn(() => order.push('clear'));
    draw({ origin: AWAY, setOrigin, mapTitleRef: title(() => order.push('focus')) });
    fireEvent.click(home());
    expect(order).toEqual(['focus', 'clear']);
  });

  it('still clears the origin when the title is not mounted', () => {
    const { setOrigin } = draw({ origin: AWAY, mapTitleRef: { current: null } });
    fireEvent.click(home());
    expect(setOrigin).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('still focuses the title when there is no way to clear the origin', () => {
    const focus = vi.fn();
    draw({ origin: AWAY, setOrigin: undefined, mapTitleRef: title(focus) });
    fireEvent.click(home());
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
