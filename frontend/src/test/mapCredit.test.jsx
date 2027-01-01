/**
 * The Met Office credit in the map's credit bar (weather-warnings-plan.md section 18.3) and the chips' line measure.
 *
 * <p>What breaks if these fail: served text becomes live HTML, a non-http URL becomes a link, the credit stays in the
 * bar after the warning has gone (or never gives Leaflet its own prefix back), the sheets do not learn its height, or
 * the chip row is never measured again when the map changes width.
 */
import React, { useRef } from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { act, render, screen } from '@testing-library/react';

const leaflet = vi.hoisted(() => ({ map: null }));
vi.mock('react-leaflet', () => ({ useMap: () => leaflet.map }));

import MapCredit from '../components/map/MapCredit.jsx';
import { creditHtml } from '../utils/mapCredit.js';
import { useChipOverflow } from '../hooks/useChipOverflow.js';

const CREDIT = { line: 'Met Office Weather Warnings © Crown Copyright 2027', url: 'https://www.metoffice.gov.uk/w' };

/** jsdom's ResizeObserver never fires: this one hands its callback out. */
function observers() {
  const calls = [];
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { calls.push(callback); }
    observe() { this.observing = true; }
    disconnect() { disconnect(); this.observing = false; }
  });
  return { calls, disconnect };
}

function control(height) {
  const box = document.createElement('div');
  Object.defineProperty(box, 'offsetHeight', { configurable: true, get: () => height.value });
  return {
    options: { prefix: 'Leaflet' },
    setPrefix: vi.fn(),
    getContainer: () => box,
  };
}

afterEach(() => { vi.unstubAllGlobals(); leaflet.map = null; });

describe('creditHtml', () => {
  const read = (credit) => {
    const host = document.createElement('div');
    host.innerHTML = creditHtml(credit);
    return host;
  };

  it('links the served line to the Met Office page in a new tab, and says so', () => {
    const link = read(CREDIT).querySelector('a');
    expect(link).toHaveAttribute('href', CREDIT.url);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link.querySelector('.sr-only').textContent).toBe(', Met Office warnings page, opens in a new tab');
    expect(link.textContent).toContain(CREDIT.line);
  });

  it('escapes what was served', () => {
    const host = read({ line: '<img src=x> "a" & \'b\'', url: 'https://example.test/?a="><script>' });
    expect(host.querySelector('img, script')).toBeNull();
    expect(host.textContent).toContain('<img src=x> "a" & \'b\'');
    expect(host.querySelector('a').getAttribute('href')).toBe('https://example.test/?a="><script>');
  });

  it.each([['a script URL', 'javascript:alert(1)'], ['no URL', undefined], ['a relative one', '/w']])(
    'prints plain text with %s',
    (_n, url) => {
      const host = read({ line: CREDIT.line, url });
      expect(host.querySelector('a')).toBeNull();
      expect(host.querySelector('[data-testid="wf-map-credit"]').textContent).toBe(CREDIT.line);
    },
  );
});

describe('MapCredit', () => {
  it('sets the prefix, reports the height, follows a resize, and puts the old prefix back', () => {
    const { calls, disconnect } = observers();
    const height = { value: 30 };
    const attribution = control(height);
    leaflet.map = { attributionControl: attribution };
    const onHeight = vi.fn();
    const view = render(<MapCredit credit={CREDIT} onHeight={onHeight} />);

    expect(attribution.setPrefix).toHaveBeenLastCalledWith(creditHtml(CREDIT));
    expect(onHeight).toHaveBeenLastCalledWith(30);
    height.value = 44;
    act(() => calls[0]());
    expect(onHeight).toHaveBeenLastCalledWith(44);
    view.rerender(<MapCredit credit={null} onHeight={onHeight} />);
    expect(attribution.setPrefix).toHaveBeenLastCalledWith('Leaflet');
    expect(onHeight).toHaveBeenLastCalledWith(0);
    expect(disconnect).toHaveBeenCalled();
  });

  it('reports no height for a control that has none, and needs no listener', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const attribution = control({ value: 0 });
    leaflet.map = { attributionControl: attribution };
    const onHeight = vi.fn();
    const view = render(<MapCredit credit={CREDIT} onHeight={onHeight} />);
    expect(onHeight).not.toHaveBeenCalled();
    view.unmount();
    expect(attribution.setPrefix).toHaveBeenLastCalledWith('Leaflet');
  });

  it.each([['no map', null], ['a map with no attribution control', {}]])('does nothing with %s', (_n, map) => {
    leaflet.map = map;
    const view = render(<MapCredit credit={CREDIT} />);
    view.unmount();
  });

  it('works with no height callback and a control with no container', () => {
    const setPrefix = vi.fn();
    leaflet.map = { attributionControl: { setPrefix } };
    render(<MapCredit credit={CREDIT} />).unmount();
    expect(setPrefix).toHaveBeenCalledTimes(2);
  });
});

describe('useChipOverflow', () => {
  function Chips({ ids, pane }) {
    const ref = useRef(null);
    const collapsed = useChipOverflow(ref, ids);
    const group = (
      <div ref={ref}>
        {ids.split(',').map((id) => <span key={id} className="wf-warnchip" />)}
        <output>{String(collapsed)}</output>
      </div>
    );
    return pane ? <div className="wf-map-tab">{group}</div> : group;
  }

  it('measures again when the map changes width, and not otherwise', () => {
    const { calls } = observers();
    let perLine = 2;
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function top() {
      return Math.floor([...this.parentElement.children].indexOf(this) / perLine) * 30;
    });
    let width = 390;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    render(<Chips ids="a,b,c,d,e" pane />);
    expect(screen.getByRole('status')).toHaveTextContent('true');

    perLine = 5;
    act(() => calls[0]());
    // The same width: the judgement stands.
    expect(screen.getByRole('status')).toHaveTextContent('true');
    width = 1280;
    act(() => calls[0]());
    expect(screen.getByRole('status')).toHaveTextContent('false');
    vi.restoreAllMocks();
  });

  it('measures again when the docked panel or the topic column changes the room, both ways', async () => {
    observers();
    let perLine = 2;
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function top() {
      return Math.floor([...this.parentElement.children].indexOf(this) / perLine) * 30;
    });
    const { container } = render(<Chips ids="a,b,c,d,e" pane />);
    const pane = container.querySelector('.wf-map-tab');
    expect(screen.getByRole('status')).toHaveTextContent('true');

    perLine = 5;
    await act(async () => { pane.style.setProperty('--wf-place-w', '384px'); });
    expect(screen.getByRole('status')).toHaveTextContent('false');
    perLine = 2;
    await act(async () => { pane.style.removeProperty('--wf-place-w'); });
    expect(screen.getByRole('status')).toHaveTextContent('true');
    perLine = 5;
    await act(async () => { pane.dataset.topicColumn = 'true'; });
    expect(screen.getByRole('status')).toHaveTextContent('false');
    perLine = 2;
    await act(async () => { delete pane.dataset.topicColumn; });
    expect(screen.getByRole('status')).toHaveTextContent('true');
    vi.restoreAllMocks();
  });

  it('judges a group outside any map, and one with no observer to hand', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    render(<Chips ids="a" pane />).unmount();
    render(<Chips ids="a" />);
    expect(screen.getByRole('status')).toHaveTextContent('false');
  });
});
