/**
 * `useFitToFrame` and the four Map tab panels that use it (the Filters popover, the Regions menu,
 * the window menu and the legend). Each of them used to keep a fixed `max-height: 420px` (the content-bounded Filters and legend panels now grow to the measured room; the list menus keep the 420px cap), which on
 * a short map frame ran past the frame's edge, was clipped by it, and left its last rows
 * unreachable. jsdom has no layout, so the rects are stubbed; the real geometry is a browser check
 * recorded in the PR.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import RegionsJump from '../components/map/RegionsJump.jsx';
import MapLegendPanel from '../components/map/MapLegendPanel.jsx';
import WindowControl from '../components/map/WindowControl.jsx';

let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));

const PROP = '--wf-fit-room';
let originalRect;
let originalInnerHeight;
let rects;

beforeEach(() => {
  mockIsMobile = false;
  originalRect = Element.prototype.getBoundingClientRect;
  originalInnerHeight = window.innerHeight;
  rects = {
    pane: { top: 100, bottom: 600 },
    'wf-jump-menu': { top: 300, bottom: 720 },
    'wf-win-menu': { top: 160, bottom: 580 },
    'wf-legend-panel': { top: 20, bottom: 560 },
  };
  Element.prototype.getBoundingClientRect = function stubRect() {
    const key = ['wf-map-tab', ...Object.keys(rects)].find((c) => this.classList.contains(c));
    const r = (key === 'wf-map-tab' ? rects.pane : rects[key]) ?? { top: 0, bottom: 0 };
    return { ...r, left: 0, right: 0, width: 0, height: r.bottom - r.top, x: 0, y: r.top };
  };
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = originalRect;
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight });
});

const room = (testid) => screen.getByTestId(testid).style.getPropertyValue(PROP);

const REGIONS = [{ name: 'North East', driveMinutes: 35, beyondArea: false, bestRating: 5 }];
const EVENTS = [{
  id: 'solar:2026-09-02:SUNSET', kind: 'solar', eventType: 'SUNSET', date: '2026-09-02',
  label: 'Tonight', time: '19:45', bestRating: 4, scored: true, badges: [],
}];

function inPane(chromeClass, node) {
  return <div className="wf-map-tab"><div className={chromeClass}>{node}</div></div>;
}

describe('Regions menu — opens down, fitted to the frame bottom', () => {
  const jump = (open) => (
    <RegionsJump open={open} onOpenChange={vi.fn()} rows={REGIONS} onSelectRegion={vi.fn()} />
  );

  it('writes the room from its top to the pane bottom, less the 8px inset', () => {
    render(inPane('wf-map-chrome-tr', jump(true)));
    expect(room('wf-jump-menu')).toBe('292px');
  });

  it('is bounded by the viewport when that ends first', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 });
    render(inPane('wf-map-chrome-tr', jump(true)));
    expect(room('wf-jump-menu')).toBe('192px');
  });

  it('writes nothing on a phone, where the menu is a sheet that scrolls its own body', () => {
    mockIsMobile = true;
    render(inPane('wf-map-chrome-tr', jump(true)));
    expect(screen.queryByTestId('wf-jump-menu')?.style.getPropertyValue(PROP) ?? '').toBe('');
  });

  it('writes nothing outside a map pane', () => {
    render(jump(true));
    expect(room('wf-jump-menu')).toBe('');
  });

  it('re-measures on a window resize', () => {
    render(inPane('wf-map-chrome-tr', jump(true)));
    rects.pane = { top: 100, bottom: 800 };
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(room('wf-jump-menu')).toBe('492px');
  });
});

describe('Window menu — opens down, fitted to the frame bottom', () => {
  it('measures once the menu is opened', () => {
    render(inPane('wf-map-chrome-tl', (
      <WindowControl events={EVENTS} activeIndex={0} onSelect={vi.fn()} />
    )));
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    // 600 − 160 − 8.
    expect(room('wf-win-menu')).toBe('432px');
  });
});

describe('Window menu — in the map view\'s header, outside the pane', () => {
  it('is fitted against the pane the view holds, not left at the 420px fallback', () => {
    render(
      <div data-map-screen="">
        <header><div className="wf-map-chrome-tl-stand-in"><WindowControl events={EVENTS} activeIndex={0} onSelect={vi.fn()} /></div></header>
        <div className="wf-map-tab" />
      </div>,
    );
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    // The pane's bottom, 600, less the menu's top, 160, less the 8px inset.
    expect(room('wf-win-menu')).toBe('432px');
  });

  it('writes nothing where the control has neither a pane nor a view around it', () => {
    render(<WindowControl events={EVENTS} activeIndex={0} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(room('wf-win-menu')).toBe('');
  });
});

describe('Legend panel — opens UP, fitted to the frame top', () => {
  const legend = (
    <MapLegendPanel
      open
      onOpenChange={vi.fn()}
      handoverFraction={0}
      ringsEnabled
      onToggleRings={vi.fn()}
    />
  );

  it('writes the room from the panel bottom up to the pane top, less the 8px inset', () => {
    rects.pane = { top: 100, bottom: 900 };
    rects['wf-legend-panel'] = { top: 300, bottom: 560 };
    render(inPane('wf-map-chrome-bl', legend));
    // 560 (panel bottom, fixed above its chip) − 100 (frame top) − 52 (the 36px control + 16px of air,
    // while --wf-chrome-tl-h is unpublished) − 8.
    expect(room('wf-legend-panel')).toBe('400px');
  });

  it('stops under the top-left chrome group, so a tall bottom-left stack cannot push it over the pill and chips', () => {
    rects.pane = { top: 100, bottom: 900 };
    rects['wf-legend-panel'] = { top: 108, bottom: 560 };
    const { container } = render(inPane('wf-map-chrome-bl', legend));
    // Unclamped the room would be 560 - 100 - 8 = 452 and the panel top would sit at the frame top + 8.
    // The group is published 96px tall: the room is 560 - (100 + 96 + 16) - 8 = 340.
    container.querySelector('.wf-map-tab').style.setProperty('--wf-chrome-tl-h', '96px');
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(room('wf-legend-panel')).toBe('340px');
  });

  it('is bounded by the viewport top when the frame starts above it', () => {
    rects.pane = { top: -200, bottom: 900 };
    rects['wf-legend-panel'] = { top: 300, bottom: 560 };
    render(inPane('wf-map-chrome-bl', legend));
    // Bounded by the viewport top (0), then 36 + 16 for the control, then 8.
    expect(room('wf-legend-panel')).toBe('500px');
  });

  it('gives a cramped frame only what it has, and never a negative figure', () => {
    rects.pane = { top: 555, bottom: 900 };
    rects['wf-legend-panel'] = { top: 300, bottom: 560 };
    render(inPane('wf-map-chrome-bl', legend));
    expect(room('wf-legend-panel')).toBe('0px');
  });
});

describe('stylesheet', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const blockOf = (cls) => {
    const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, sel, body]) => body.includes('max-height')
        && sel.split(',').some((s) => s.trim() === cls));
    expect(blocks).toHaveLength(1);
    return blocks[0][2];
  };

  const scrollsInside = (body) => {
    expect(body).toMatch(/overflow-y:\s*auto;/);
    expect(body).toMatch(/overscroll-behavior:\s*contain;/);
    expect(body).toMatch(/scroll-padding-block:\s*6px;/);
  };

  it.each(['.wf-win-menu', '.wf-jump-menu'])(
    '%s (a list that can be long) is capped at 420px or the measured room, whichever is less',
    (cls) => {
      const body = blockOf(cls);
      expect(body).toMatch(/max-height:\s*min\(420px,\s*var\(--wf-fit-room,\s*420px\)\);/);
      scrollsInside(body);
    },
  );

  it.each(['.wf-legend-panel', '.wf-filters-panel'])(
    '%s grows to the measured room (420px only when unmeasured) and scrolls inside it',
    (cls) => {
      const body = blockOf(cls);
      expect(body).toMatch(/max-height:\s*var\(--wf-fit-room,\s*420px\);/);
      expect(body).not.toMatch(/min\(420px/);
      scrollsInside(body);
    },
  );

  it('the window menu is a head over a scrolling body: the body scrolls, the box scrolls only in the short fit', () => {
    const rule = (sel) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, s]) => s.trim() === sel).map(([, , body]) => body).join(' ');
    expect(rule('.wf-win-menu.wf-win-menu-split')).toMatch(/display:\s*flex;[\s\S]*flex-direction:\s*column;/);
    expect(rule('.wf-win-menu-split:not([data-fit="short"])')).toMatch(/overflow-y:\s*hidden;/);
    expect(rule('.wf-win-menu-head')).toMatch(/flex:\s*none;/);
    const body = rule('.wf-win-menu-body');
    expect(body).toMatch(/overflow-y:\s*auto;/);
    expect(body).toMatch(/overscroll-behavior:\s*contain;/);
    expect(body).toMatch(/position:\s*relative;/);
    expect(body).toMatch(/min-height:\s*0;/);
    expect(rule('.wf-win-menu-split[data-fit="short"] > .wf-win-menu-body')).toMatch(/overflow:\s*visible;/);
  });

  it('an open Regions or window menu lifts its cluster to the menus rung', () => {
    expect(css).toMatch(/\.wf-map-chrome-tl:has\(\.wf-win-menu\)/);
    expect(css).toMatch(/\.wf-map-chrome-tl:has\(\.wf-win-menu\)\s*\{\s*z-index:\s*1500;\s*\}/);
  });
});

describe('the frame a toolbar menu is measured against (Fell F5f)', () => {
  it('climbs past the top-left chrome group, which is only the toolbar\'s own offset parent', () => {
    // jsdom has no layout: stand in for the browser's `offsetParent` chain toolbar -> group -> frame.
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get() {
        if (this.classList.contains('toolbar-stand-in')) return this.closest('[data-testid="wf-map-chrome-tl"]');
        if (this.getAttribute('data-testid') === 'wf-map-chrome-tl') return this.closest('.wf-frame-stand-in');
        return null;
      },
    });
    rects['wf-frame-stand-in'] = { top: 100, bottom: 600 };
    rects['wf-jump-menu'] = { top: 300, bottom: 720 };
    try {
      render(
        <div className="wf-map-tab">
          <div className="wf-frame-stand-in">
            <div data-testid="wf-map-chrome-tl">
              <div className="toolbar-stand-in">
                <RegionsJump open onOpenChange={vi.fn()} rows={REGIONS} onSelectRegion={vi.fn()} />
              </div>
            </div>
          </div>
        </div>,
      );
      // Measured to the frame's bottom (600 - 300 - 8), not to the group's own (zero-size) box.
      expect(room('wf-jump-menu')).toBe('292px');
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
      else delete HTMLElement.prototype.offsetParent;
    }
  });
});
