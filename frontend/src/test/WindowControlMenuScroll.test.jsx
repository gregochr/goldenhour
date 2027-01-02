/**
 * The open window menu is a non-scrolling head (the pull-down block) over a scrolling body (`.wf-win-menu-body`);
 * `useMenuScroll` opens the body on the active row's day, or, in the short fit (`data-fit="short"`), the outer box.
 * jsdom has no layout, so the sizes are stubbed; the real geometry is the E2E `map-window-menu.spec.js`.
 *
 * <p><b>What breaks if these fail:</b> the pull-down scrolls off the top when the active window is far down the list
 * again, a short frame gets a scroll box inside a scroll box, or the reading order (pull-down, earlier head, scope note,
 * listbox, drilldown row, guide) changes.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render, screen, fireEvent, cleanup,
} from '@testing-library/react';
import WindowControl from '../components/map/WindowControl.jsx';

let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));
vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const EVENTS = [
  {
    id: 'solar:2026-09-02:SUNRISE', kind: 'solar', eventType: 'SUNRISE', date: '2026-09-02', label: 'Today', time: '06:30', bestRating: 3, scored: true, badges: [],
  },
  {
    id: 'solar:2026-09-02:SUNSET', kind: 'solar', eventType: 'SUNSET', date: '2026-09-02', label: 'Tonight', time: '19:45', bestRating: 4, scored: true, badges: [],
  },
];
const PULLDOWN = { content: <p data-testid="pd-content">Golden hour</p>, phone: false, open: false, onOpenChange: vi.fn() };

let maxHeight;
let rowTop;
let headingTop;
let observers;
const saved = {};

beforeEach(() => {
  mockIsMobile = false;
  maxHeight = '420px';
  rowTop = 300;
  headingTop = 100;
  observers = [];
  saved.computed = window.getComputedStyle;
  saved.rect = Element.prototype.getBoundingClientRect;
  saved.offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  saved.clientHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
  saved.RO = globalThis.ResizeObserver;
  window.getComputedStyle = (el) => (el?.getAttribute?.('data-testid') === 'wf-win-menu'
    ? { maxHeight } : saved.computed(el));
  Element.prototype.getBoundingClientRect = function stub() {
    const isRow = this.getAttribute('role') === 'option';
    const isHeading = ['wf-win-day', 'wf-win-sub'].includes(this.getAttribute('data-testid'));
    const top = isRow ? rowTop : isHeading ? headingTop : 100;
    return {
      top, bottom: top + 48, left: 0, right: 0, width: 0, height: 48, x: 0, y: top,
    };
  };
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() { return this.classList.contains('wf-win-menu-head') ? 40 : 48; },
  });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return 200; } });
  globalThis.ResizeObserver = class {
    constructor(cb) { this.cb = cb; this.disconnect = vi.fn(); observers.push(this); }

    observe(el) { (this.els ??= []).push(el); }
  };
});

afterEach(() => {
  window.getComputedStyle = saved.computed;
  Element.prototype.getBoundingClientRect = saved.rect;
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', saved.offsetHeight);
  Object.defineProperty(Element.prototype, 'clientHeight', saved.clientHeight);
  globalThis.ResizeObserver = saved.RO;
});

/** The two days before and after: the active row (tonight) sits in the SECOND group of the list. */
const TWO_DAYS = [
  {
    id: 'solar:2026-09-01:SUNSET', kind: 'solar', eventType: 'SUNSET', date: '2026-09-01', label: 'Yesterday', time: '19:47', past: true, badges: [],
  },
  ...EVENTS,
];

function open(pulldown = PULLDOWN, events = EVENTS) {
  render(<WindowControl events={events} activeIndex={events.length - 1} onSelect={() => {}} onOpenWindowPanel={() => {}} pulldown={pulldown} />);
  fireEvent.click(screen.getByTestId('wf-win-pill'));
  return { menu: screen.getByTestId('wf-win-menu'), body: screen.queryByTestId('wf-win-menu-body') };
}

describe('the open window menu: a head over a body', () => {
  // Heading 150px down the body's content, the row 40px under it and wholly in the 200px: the heading goes on top.
  const onSecondDay = () => { headingTop = 250; rowTop = 290; };

  it('opens the split body with the active day heading at the top, though the row was already in view', () => {
    onSecondDay();
    const { body } = open(PULLDOWN, TWO_DAYS);
    expect(body.scrollTop).toBe(150);
  });

  it('opens at zero when the active day is the first group, with the row in view', () => {
    headingTop = 150;
    rowTop = 190;
    const { body } = open();
    expect(body.scrollTop).toBe(0);
  });

  it('puts an EARLIER day on top by its sub-header', () => {
    onSecondDay();
    const older = {
      ...TWO_DAYS[0], id: 'solar:2026-08-31:SUNSET', date: '2026-08-31', label: 'Mon',
    };
    render(<WindowControl events={[older, ...TWO_DAYS]} activeIndex={1} onSelect={() => {}} />);
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu-body').scrollTop).toBe(150);
  });

  it('keeps the short fit and the phone on the least movement: a row in view is left alone', () => {
    onSecondDay();
    rowTop = 110;
    maxHeight = '150px';
    const { menu, body } = open(PULLDOWN, TWO_DAYS);
    expect(menu.scrollTop).toBe(0);
    expect(body.scrollTop).toBe(0);
    cleanup();
    mockIsMobile = true;
    expect(open(null, TWO_DAYS).menu.scrollTop).toBe(0);
  });

  it('applies the heading rule when a fit flip returns to split', () => {
    onSecondDay();
    maxHeight = '150px';
    const { menu, body } = open(PULLDOWN, TWO_DAYS);
    const mine = observers.find((o) => o.els?.includes(menu));
    // Short: the least movement on the box (row bottom 238 over 200, plus the pad).
    expect(menu.scrollTop).toBe(44);
    maxHeight = '420px';
    mine.cb();
    expect(body.scrollTop).toBe(150);
  });

  it('scrolls the BODY to the active row and leaves the box and the head alone', () => {
    const { menu, body } = open();
    expect(menu.dataset.fit).toBe('split');
    // Row top 200 below the body's, bottom 248 over its 200px: 248 - 200 + 6.
    expect(body.scrollTop).toBe(54);
    expect(menu.scrollTop).toBe(0);
    expect(menu).toContainElement(screen.getByTestId('wf-win-menu-head'));
    expect(body).not.toContainElement(screen.getByTestId('pd-content'));
  });

  it('leaves the body where it was when the active row is already in view', () => {
    rowTop = 110;
    const { body } = open();
    expect(body.scrollTop).toBe(0);
  });

  it('is the short fit when the room cannot hold the head and about three rows: the box scrolls, not the body', () => {
    maxHeight = '150px';
    const { menu, body } = open();
    expect(menu.dataset.fit).toBe('short');
    expect(menu.scrollTop).toBe(54);
    expect(body.scrollTop).toBe(0);
  });

  it('draws no head, and still scrolls the body, when there is no pull-down content', () => {
    const { menu, body } = open(null);
    expect(screen.queryByTestId('wf-win-menu-head')).toBeNull();
    expect(menu.dataset.fit).toBe('split');
    expect(body.scrollTop).toBe(54);
  });

  it('re-reads the fit when the menu is resized, and stops watching when it closes', () => {
    const { menu } = open();
    const mine = observers.find((o) => o.els?.includes(menu));
    expect(menu.dataset.fit).toBe('split');
    maxHeight = '120px';
    mine.cb();
    expect(menu.dataset.fit).toBe('short');
    maxHeight = '420px';
    mine.cb();
    expect(menu.dataset.fit).toBe('split');
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(mine.disconnect).toHaveBeenCalled();
  });

  it('watches the head too, and a head that grows while open flips the mode and brings the active row back', () => {
    const { menu, body } = open();
    const head = screen.getByTestId('wf-win-menu-head');
    const mine = observers.find((o) => o.els?.includes(menu));
    expect(mine.els).toContain(head);
    expect(body.scrollTop).toBe(54);
    // The room is unchanged but the head is now so tall the body would fall under three rows.
    maxHeight = '190px';
    mine.cb();
    expect(menu.dataset.fit).toBe('short');
    // The body stops scrolling (its offset is cleared) and the box takes the active row.
    expect(body.scrollTop).toBe(0);
    expect(menu.scrollTop).toBe(54);
    maxHeight = '420px';
    mine.cb();
    expect(menu.dataset.fit).toBe('split');
    // Back to split: a split box is `overflow: hidden`, so its stale offset is cleared and the body shows the row.
    expect(menu.scrollTop).toBe(0);
    expect(body.scrollTop).toBe(54);
  });

  it('does not re-scroll when a resize leaves the mode as it was', () => {
    const { menu, body } = open();
    const mine = observers.find((o) => o.els?.includes(menu));
    body.scrollTop = 20;
    mine.cb();
    expect(body.scrollTop).toBe(20);
  });

  it('on a phone is the control it always was: no split class, no fit, no data-fit, the box scrolls', () => {
    mockIsMobile = true;
    const { menu } = open(null);
    expect(menu).not.toHaveClass('wf-win-menu-split');
    expect(menu.dataset.fit).toBeUndefined();
    expect(menu.style.getPropertyValue('--wf-fit-room')).toBe('');
    expect(screen.queryByTestId('wf-win-menu-body')).toBeNull();
    expect(screen.queryByTestId('wf-win-menu-head')).toBeNull();
    expect(menu.scrollTop).toBe(54);
    expect(observers.find((o) => o.els?.includes(menu))).toBeUndefined();
    expect(screen.getByTestId('wf-win-listbox')).toBeInTheDocument();
  });

  it('keeps the reading order: pull-down, scope note is inside the body ahead of the listbox, then the guide', () => {
    const { body } = open();
    const head = screen.getByTestId('wf-win-menu-head');
    const listbox = screen.getByTestId('wf-win-listbox');
    expect(head.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(body).toContainElement(listbox);
    expect(listbox.compareDocumentPosition(screen.getByTestId('wf-win-more')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('wf-win-more').compareDocumentPosition(screen.getByTestId('wf-win-guide'))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('aria-controls', listbox.id);
  });
});
