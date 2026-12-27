import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import MapScreenOrigin from '../components/shell/MapScreenOrigin.jsx';

/**
 * The map view's origin chip and away-from-home button (shell-app-split-plan.md W8). Their text, class and order of
 * focus are pinned through the shell in `WindowFirstShellMapView`; these hold the component's own contract.
 */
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
  return { container, setOrigin };
};
const home = () => screen.getByRole('button', { name: 'Plan from home again' });

afterEach(cleanup);

describe('MapScreenOrigin off the phone', () => {
  it('draws the chip as an inert span', () => {
    draw();
    expect(screen.getByTestId('map-screen-origin').tagName).toBe('SPAN');
  });

  it('carries the pane button and chip classes', () => {
    draw();
    expect(screen.getByTestId('map-screen-origin')).toHaveAttribute('class', 'wf-map-screen-btn wf-map-screen-origin tabular-nums');
  });

  it('draws no home button at home', () => {
    draw();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('draws a plain home button when away', () => {
    draw({ origin: AWAY });
    expect(home()).toHaveAttribute('type', 'button');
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

  it('draws the home button as the 44px icon class when away', () => {
    draw({ isMobile: true, origin: AWAY });
    expect(home()).toHaveClass('h-11', 'w-11');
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

  it('still clears the origin when the title is not mounted', () => {
    const { setOrigin } = draw({ origin: AWAY, mapTitleRef: { current: null } });
    fireEvent.click(home());
    expect(setOrigin).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('throws nothing when there is no way to clear the origin', async () => {
    const errors = [];
    const onError = (event) => { errors.push(event.message); event.preventDefault(); };
    window.addEventListener('error', onError);
    try {
      draw({ origin: AWAY, setOrigin: null });
      await act(async () => { fireEvent.click(home()); });
    } finally {
      window.removeEventListener('error', onError);
    }
    expect(errors).toEqual([]);
  });

  it('still focuses the title when there is no way to clear the origin', () => {
    const focus = vi.fn();
    draw({ origin: AWAY, setOrigin: null, mapTitleRef: title(focus) });
    fireEvent.click(home());
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
