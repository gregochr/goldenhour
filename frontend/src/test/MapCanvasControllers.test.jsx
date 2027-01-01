/**
 * `MapCanvasControllers` — the map's non-drawing children (trackers, dismissals, cameras), split out of
 * `MapCanvasLayers` (code-quality-plan.md Phase 2f-7a). Each export is a fragment of sibling controllers; the
 * controllers themselves are stubs that record their props.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { seen, stub } from './mapCanvasMocks.jsx';

vi.mock('../components/map/controllers/MapName.jsx', () => ({ default: (p) => stub('map-name')(p) }));

import {
  ChromeControllers, DismissControllers, CameraControllers,
} from '../components/map/MapCanvasControllers.jsx';

const testIds = (container) => Array.from(container.querySelectorAll('[data-testid]'))
  .map((el) => el.dataset.testid);

const dismissProps = () => ({
  sheetSection: null,
  askMode: 'closed',
  askPhase: 'idle',
  setOpenMapMenu: vi.fn(),
  askMoveClockRef: { current: 0 },
  tideUpsellOpen: false,
  closeTideUpsell: vi.fn(),
  setSelectedLocationName: vi.fn(),
  tideUpsellMoveClocks: [{ current: 0 }, { current: 0 }],
  resizeNonce: 3,
});

beforeEach(() => {
  for (const key of Object.keys(seen)) delete seen[key];
});

describe('ChromeControllers', () => {
  const chrome = {
    setZoom: vi.fn(),
    homeCoords: { lat: 1, lon: 2 },
    origin: { id: 'home', name: 'Home' },
    resetToMyArea: vi.fn(),
    onOpenSettings: vi.fn(),
    handleTideBounds: vi.fn(),
    credit: { line: 'Met Office', url: 'https://example.test/' },
    onCreditHeight: vi.fn(),
  };

  it('mounts the trackers, home control, zoom positioner and attribution toggle in order', () => {
    const { container } = render(<ChromeControllers chrome={chrome} isMobile />);

    expect(testIds(container)).toEqual([
      'map-name', 'zoom-tracker', 'centre-home', 'zoom-positioner', 'attribution', 'map-credit', 'bounds-tracker',
    ]);
  });

  it('forwards the callbacks by identity and enables the attribution toggle on the phone only', () => {
    const { unmount } = render(<ChromeControllers chrome={chrome} isMobile />);
    expect(seen['zoom-tracker'].onZoom).toBe(chrome.setZoom);
    expect(seen['bounds-tracker'].onBounds).toBe(chrome.handleTideBounds);
    expect(seen['centre-home'].onResetScope).toBe(chrome.resetToMyArea);
    expect(seen['centre-home'].onOpenSettings).toBe(chrome.onOpenSettings);
    expect(seen.attribution.enabled).toBe(true);
    expect(seen['map-credit'].credit).toBe(chrome.credit);
    expect(seen['map-credit'].onHeight).toBe(chrome.onCreditHeight);
    unmount();

    render(<ChromeControllers chrome={chrome} isMobile={false} />);
    expect(seen.attribution.enabled).toBe(false);
  });
});

describe('DismissControllers', () => {
  it('mounts the sheet dismissal first on the phone, and not at all elsewhere', () => {
    const { container, unmount } = render(<DismissControllers dismiss={dismissProps()} isMobile />);
    expect(testIds(container)).toEqual(['sheet-dismiss', 'background-click', 'tide-dismiss', 'size-sync']);
    unmount();

    const wide = render(<DismissControllers dismiss={dismissProps()} isMobile={false} />);
    expect(testIds(wide.container)).toEqual(['background-click', 'tide-dismiss', 'size-sync']);
    expect(screen.queryByTestId('sheet-dismiss')).not.toBeInTheDocument();
  });

  it.each([
    ['a press', (map) => fireEvent.pointerDown(map), true, 'true'],
    ['a wheel', (map) => fireEvent.wheel(map), true, 'true'],
    ['a key', (map) => fireEvent.keyDown(map, { key: '+' }), true, 'true'],
    ['a press off the map', () => fireEvent.pointerDown(document.body), true, undefined],
    ['a press off the phone', (map) => fireEvent.pointerDown(map), false, undefined],
  ])('marks the map the reader has touched: %s', (_how, touch, isMobile, marked) => {
    const host = document.body.appendChild(document.createElement('div'));
    host.setAttribute('data-map-screen', '');
    const { unmount } = render(<DismissControllers dismiss={dismissProps()} isMobile={isMobile} />, { container: host });

    touch(host);

    expect(host.dataset.readerTouched).toBe(marked);
    unmount();
    host.remove();
  });

  it('closes an open warning popover on a bare-map click, and leaves the selected place', () => {
    const dismiss = { ...dismissProps(), warningShown: true, closeWarning: vi.fn() };
    render(<DismissControllers dismiss={dismiss} isMobile={false} />);

    seen['background-click'].onBackgroundClick();

    expect(dismiss.closeWarning).toHaveBeenCalledTimes(1);
    expect(dismiss.setSelectedLocationName).not.toHaveBeenCalled();
  });

  it('collapses the open menu from the sheet dismissal', () => {
    const dismiss = dismissProps();
    render(<DismissControllers dismiss={dismiss} isMobile />);

    seen['sheet-dismiss'].onCollapse();

    expect(dismiss.setOpenMapMenu).toHaveBeenCalledWith(null);
  });

  it('treats an open sheet section, or an Ask that is expanded and not busy, as open', () => {
    const open = (over) => {
      const { unmount } = render(<DismissControllers dismiss={{ ...dismissProps(), ...over }} isMobile />);
      const value = seen['sheet-dismiss'].open;
      unmount();
      return value;
    };

    expect(open({ sheetSection: 'tide' })).toBe(true);
    expect(open({ askMode: 'expanded', askPhase: 'idle' })).toBe(true);
    expect(open({ askMode: 'expanded', askPhase: 'busy' })).toBe(false);
    expect(open({ askMode: 'peek' })).toBe(false);
  });

  it('clears the selection on a background click', () => {
    const dismiss = dismissProps();
    render(<DismissControllers dismiss={dismiss} isMobile={false} />);

    seen['background-click'].onBackgroundClick();

    expect(dismiss.setSelectedLocationName).toHaveBeenCalledWith(null);
    expect(dismiss.closeTideUpsell).not.toHaveBeenCalled();
  });

  it('closes only the tide upsell on a background click while it is open', () => {
    const dismiss = { ...dismissProps(), tideUpsellOpen: true };
    render(<DismissControllers dismiss={dismiss} isMobile={false} />);

    seen['background-click'].onBackgroundClick();

    expect(dismiss.closeTideUpsell).toHaveBeenCalledTimes(1);
    expect(dismiss.setSelectedLocationName).not.toHaveBeenCalled();
  });

  it('forwards the tide upsell state, closer, move clocks and size trigger', () => {
    const dismiss = { ...dismissProps(), tideUpsellOpen: true };
    render(<DismissControllers dismiss={dismiss} isMobile={false} />);

    expect(seen['tide-dismiss'].open).toBe(true);
    expect(seen['tide-dismiss'].onClose).toBe(dismiss.closeTideUpsell);
    expect(seen['tide-dismiss'].ownMoveUntil).toBe(dismiss.tideUpsellMoveClocks);
    expect(seen['size-sync'].trigger).toBe(3);
  });
});

describe('CameraControllers', () => {
  const camera = {
    flyTarget: { lat: 1, lon: 2 },
    stampOwnCameraMove: vi.fn(),
    setFlyInFlight: vi.fn(),
    fitBoundsTarget: { bounds: [[0, 0], [1, 1]] },
    paneVisible: false,
    askAnswerId: 'a1',
    askPickSpots: [{ name: 'p' }],
    askSelection: { name: 'p' },
    askInset: { bottom: 1 },
    stampAskMove: vi.fn(),
    stampViewTaken: vi.fn(),
  };

  it('mounts fly-to, then fit, then Ask in that order (the door fit must land last)', () => {
    const { container } = render(<CameraControllers camera={camera} panelShown placePanelOpen={false} />);

    expect(testIds(container)).toEqual(['fly-to', 'fit-bounds', 'ask-camera']);
  });

  it('holds the door cameras on panelShown, not on the pane\'s visibility', () => {
    render(<CameraControllers camera={{ ...camera, paneVisible: false }} panelShown placePanelOpen />);

    expect(seen['fly-to'].active).toBe(true);
    expect(seen['fit-bounds'].active).toBe(true);
    expect(seen['ask-camera'].active).toBe(false);
    expect(seen['fly-to'].placePanelOpen).toBe(true);
  });

  it('holds Ask\'s camera on paneVisible, not on panelShown', () => {
    render(<CameraControllers camera={{ ...camera, paneVisible: true }} panelShown={false} placePanelOpen={false} />);

    expect(seen['fly-to'].active).toBe(false);
    expect(seen['fit-bounds'].active).toBe(false);
    expect(seen['ask-camera'].active).toBe(true);
  });

  it('forwards targets and callbacks by identity', () => {
    render(<CameraControllers camera={camera} panelShown placePanelOpen={false} />);

    expect(seen['fly-to'].target).toBe(camera.flyTarget);
    expect(seen['fly-to'].onProgrammaticMove).toBe(camera.stampOwnCameraMove);
    expect(seen['fly-to'].onFlightChange).toBe(camera.setFlyInFlight);
    expect(seen['fit-bounds'].target).toBe(camera.fitBoundsTarget);
    expect(seen['ask-camera'].points).toBe(camera.askPickSpots);
    expect(seen['ask-camera'].onOwnMove).toBe(camera.stampAskMove);
    expect(seen['ask-camera'].onTakeView).toBe(camera.stampViewTaken);
  });
});
