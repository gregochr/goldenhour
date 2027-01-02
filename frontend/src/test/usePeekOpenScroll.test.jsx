/**
 * The phone peek sheet's Windows section opens on the active window's day (`usePeekOpenScroll`, owner 2027-01-02).
 * jsdom has no layout, so positions are stubbed by element; the real geometry, through the sheet's height transition,
 * is the E2E `map-window-menu.spec.js`.
 *
 * <p><b>What breaks if these fail:</b> the sheet opens with past days filling it and the current window at the bottom,
 * re-scrolls under the reader while open, or leaves the Tide and Layers sections pre-scrolled.
 */
import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import MapPeekSheet, { MapPeekWindowsSection } from '../components/map/MapPeekSheet.jsx';

const row = (date, eventType, past = false) => ({
  id: `solar:${date}:${eventType}`, kind: 'solar', eventType, date, label: date, time: '07:00', scored: true, past,
});
const ROWS = [
  row('2026-09-01', 'SUNRISE', true),
  row('2026-09-01', 'SUNSET', true),
  row('2026-09-02', 'SUNRISE', true),
  row('2026-09-02', 'SUNSET'),
  row('2026-09-03', 'SUNRISE'),
  row('2026-09-03', 'SUNSET'),
];

/** Content offsets, in the body: each past day's sub-heading, and each row. */
let tops;
let bodyHeight;
const saved = {};

beforeEach(() => {
  bodyHeight = 250;
  tops = {
    'sub:0': 60,
    'sub:1': 180,
    'solar:2026-09-01:SUNRISE': 80,
    'solar:2026-09-01:SUNSET': 128,
    'solar:2026-09-02:SUNRISE': 200,
    'solar:2026-09-02:SUNSET': 250,
    'solar:2026-09-03:SUNRISE': 300,
    'solar:2026-09-03:SUNSET': 350,
  };
  saved.rect = Element.prototype.getBoundingClientRect;
  saved.offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  saved.clientHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
  Element.prototype.getBoundingClientRect = function stub() {
    const body = this.closest('.wf-map-peek-body');
    let key = this.dataset.evId;
    if (this.dataset.testid === 'wf-map-peek-sub') {
      key = `sub:${[...body.querySelectorAll('[data-testid="wf-map-peek-sub"]')].indexOf(this)}`;
    }
    const top = key ? tops[key] - body.scrollTop : 0;
    return { top, bottom: top + 48 };
  };
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 48 });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => bodyHeight });
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = saved.rect;
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', saved.offsetHeight);
  Object.defineProperty(Element.prototype, 'clientHeight', saved.clientHeight);
  delete Element.prototype.getAnimations;
});

function sheet(activeId, section = 'win', rows = ROWS) {
  return (
    <MapPeekSheet
      section={section}
      onPressWindows={() => {}}
      onPressLayers={() => {}}
      windowsBody={<MapPeekWindowsSection heading="Tonight" rows={rows} activeId={activeId} onSelect={() => {}} />}
      layersBody={<p>layers</p>}
    />
  );
}

const body = () => screen.getByTestId('wf-map-peek-body');

describe('the phone Windows section opens on the current window', () => {
  it('puts an upcoming window\'s day, its first later row, at the top', () => {
    render(sheet('solar:2026-09-03:SUNSET'));
    expect(body().scrollTop).toBe(300);
  });

  it('puts a past window\'s day sub-heading at the top', () => {
    render(sheet('solar:2026-09-02:SUNRISE'));
    expect(body().scrollTop).toBe(180);
  });

  it('opens at zero for the first group in the list, and for the first later day with no past days', () => {
    render(sheet('solar:2026-09-01:SUNSET'));
    expect(body().scrollTop).toBe(0);
    // With no past days that row is the first in the list, just under the heading.
    tops['solar:2026-09-02:SUNSET'] = 60;
    render(sheet('solar:2026-09-02:SUNSET', 'win', ROWS.slice(3)));
    expect(screen.getAllByTestId('wf-map-peek-body')[1].scrollTop).toBe(0);
  });

  it('brings the first group\'s active row into view when at zero it would be below the fold', () => {
    bodyHeight = 100;
    render(sheet('solar:2026-09-01:SUNSET'));
    // Row bottom 176 in a 100px body, plus the 6px pad.
    expect(body().scrollTop).toBe(82);
  });

  it('scrolls further than the day start only when the row would not be wholly in view', () => {
    bodyHeight = 90;
    render(sheet('solar:2026-09-03:SUNSET'));
    expect(body().scrollTop).toBe(350 + 48 - 90 + 6);
  });

  it('settles a short body only when the sheet\'s transition has ended', async () => {
    bodyHeight = 90;
    let finish;
    const finished = new Promise((resolve) => { finish = resolve; });
    Element.prototype.getAnimations = () => [{ finished }];
    render(sheet('solar:2026-09-03:SUNSET'));
    // Before paint, and while the sheet grows: the day start.
    expect(body().scrollTop).toBe(300);
    bodyHeight = 250;
    await act(async () => { finish(); await finished; });
    expect(body().scrollTop).toBe(300);
  });

  it('brings the row into view once the transition ends and the open body is still too short', async () => {
    bodyHeight = 90;
    const finished = Promise.resolve();
    Element.prototype.getAnimations = () => [{ finished }];
    render(sheet('solar:2026-09-03:SUNSET'));
    await act(async () => { await finished; });
    expect(body().scrollTop).toBe(314);
  });

  it('does not scroll again while open: a new active row or more rows leave the reader\'s place', () => {
    const view = render(sheet('solar:2026-09-03:SUNSET'));
    body().scrollTop = 40;
    view.rerender(sheet('solar:2026-09-02:SUNSET', 'win', [row('2026-08-31', 'SUNSET', true), ...ROWS]));
    expect(body().scrollTop).toBe(40);
  });

  it('leaves the shared body at the top for the next section, and re-opens on the day after', () => {
    const view = render(sheet('solar:2026-09-03:SUNSET'));
    view.rerender(sheet('solar:2026-09-03:SUNSET', 'lay'));
    expect(body().scrollTop).toBe(0);
    view.rerender(sheet('solar:2026-09-03:SUNSET'));
    expect(body().scrollTop).toBe(300);
  });

  it('is left alone with no active row, and never scrolls an ancestor', () => {
    const view = render(sheet(null));
    expect(body().scrollTop).toBe(0);
    view.rerender(sheet(null, null));
    render(sheet('solar:2026-09-03:SUNSET'));
    expect(screen.getAllByTestId('wf-map-peek')[1].scrollTop).toBe(0);
    expect(document.documentElement.scrollTop).toBe(0);
  });
});
