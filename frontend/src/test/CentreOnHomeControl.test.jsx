/**
 * `CentreOnHomeControl` — the "⌂" Leaflet control. jsdom has no Leaflet: `leaflet` is mocked with a `Control`
 * class that records the map it is added to, and `useMap()` hands back a stub carrying `addControl` (the guard
 * the real component reads).
 *
 * <p>The matrix: `unknown` (homeCoords undefined, no origin) renders nothing; a home coordinate OR an origin makes
 * the button actionable ("Reset to My area", `onResetScope`); otherwise it is the disabled "Set your home
 * postcode" prompt, which opens Settings.
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { controls, disableClick, disableScroll } = vi.hoisted(() => ({
  controls: [],
  disableClick: vi.fn(),
  disableScroll: vi.fn(),
}));

vi.mock('leaflet', () => {
  class Control {
    constructor(options) {
      this.options = options;
      this.remove = vi.fn();
      controls.push(this);
    }

    addTo(map) {
      this.map = map;
      this.container = this.onAdd(map);
      document.body.appendChild(this.container); // Leaflet puts it in the map's corner; the page here
      return this;
    }
  }
  const L = { Control, DomEvent: { disableClickPropagation: disableClick, disableScrollPropagation: disableScroll } };
  return { default: L };
});

let fakeMap;
vi.mock('react-leaflet', () => ({ useMap: () => fakeMap }));

import CentreOnHomeControl from '../components/map/controllers/CentreOnHomeControl.jsx';

beforeEach(() => {
  controls.length = 0;
  disableClick.mockClear();
  disableScroll.mockClear();
  fakeMap = { addControl: vi.fn() };
});

afterEach(() => {
  document.querySelectorAll('.map-home-control').forEach((el) => el.remove());
});

describe('CentreOnHomeControl', () => {
  it('renders nothing while home is unknown and no origin is in force', () => {
    render(<CentreOnHomeControl homeCoords={undefined} />);

    expect(screen.queryByTestId('centre-on-home')).toBeNull();
  });

  it('is actionable with a home coordinate and resets scope on click', () => {
    const onResetScope = vi.fn();
    const onOpenSettings = vi.fn();
    render(<CentreOnHomeControl
      homeCoords={{ lat: 54, lon: -2 }}
      onResetScope={onResetScope}
      onOpenSettings={onOpenSettings}
    />);

    const button = screen.getByTestId('centre-on-home');
    expect(button).toHaveAttribute('aria-label', 'Reset to My area');
    expect(button).toHaveAttribute('title', 'Reset to My area');
    expect(button).not.toHaveAttribute('data-disabled');

    fireEvent.click(button);

    expect(onResetScope).toHaveBeenCalledTimes(1);
    expect(onOpenSettings).not.toHaveBeenCalled();
  });

  it('is actionable with an origin and no home coordinate (null or unknown)', () => {
    const onResetScope = vi.fn();
    const origin = { id: 7, name: 'Keswick', baseName: 'Keswick' };
    const view = render(<CentreOnHomeControl homeCoords={null} origin={origin} onResetScope={onResetScope} />);

    fireEvent.click(screen.getByTestId('centre-on-home'));
    expect(onResetScope).toHaveBeenCalledTimes(1);

    view.rerender(<CentreOnHomeControl homeCoords={undefined} origin={origin} onResetScope={onResetScope} />);
    expect(screen.getByTestId('centre-on-home')).toHaveAttribute('aria-label', 'Reset to My area');
  });

  it('is the disabled postcode prompt with no home and no origin, and a click opens Settings', () => {
    const onResetScope = vi.fn();
    const onOpenSettings = vi.fn();
    render(<CentreOnHomeControl homeCoords={null} onResetScope={onResetScope} onOpenSettings={onOpenSettings} />);

    const button = screen.getByTestId('centre-on-home');
    expect(button).toHaveAttribute('aria-label', 'Set your home postcode in Settings');
    expect(button).toHaveAttribute('data-disabled', 'true');

    fireEvent.click(button);

    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onResetScope).not.toHaveBeenCalled();
  });

  it('a half-known home coordinate is not a home', () => {
    render(<CentreOnHomeControl homeCoords={{ lat: 54 }} />);

    expect(screen.getByTestId('centre-on-home')).toHaveAttribute('data-disabled', 'true');
  });

  it('survives clicks with no handlers supplied', () => {
    const view = render(<CentreOnHomeControl homeCoords={{ lat: 54, lon: -2 }} />);
    expect(() => fireEvent.click(screen.getByTestId('centre-on-home'))).not.toThrow();

    view.rerender(<CentreOnHomeControl homeCoords={null} />);
    expect(() => fireEvent.click(screen.getByTestId('centre-on-home'))).not.toThrow();
  });

  it('attaches a bottom-right control to the map, stopping click and scroll propagation, and removes it on unmount', () => {
    const view = render(<CentreOnHomeControl homeCoords={{ lat: 54, lon: -2 }} />);

    expect(controls).toHaveLength(1);
    const [control] = controls;
    expect(control.options).toEqual({ position: 'bottomright' });
    expect(control.map).toBe(fakeMap);
    expect(control.container).toHaveClass('map-home-control');
    expect(disableClick).toHaveBeenCalledWith(control.container);
    expect(disableScroll).toHaveBeenCalledWith(control.container);

    view.unmount();

    expect(control.remove).toHaveBeenCalledTimes(1);
  });

  it('stays attached while home is unknown (the empty container keeps the corner stack steady)', () => {
    render(<CentreOnHomeControl homeCoords={undefined} />);

    expect(controls).toHaveLength(1);
  });

  it('does not attach when the map is a harness stub with no addControl', () => {
    fakeMap = {};
    render(<CentreOnHomeControl homeCoords={{ lat: 54, lon: -2 }} />);

    expect(controls).toHaveLength(0);
    expect(disableClick).not.toHaveBeenCalled();
  });
});
