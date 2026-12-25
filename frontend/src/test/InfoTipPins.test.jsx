import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import InfoTip from '../components/InfoTip.jsx';

/**
 * What `InfoTip`'s open popover listens to, and where it lands (frontend-debt-plan.md R1): the
 * listeners and the sums move into a hook, and none of them may be lost on the way.
 */

const WIDTH = globalThis.innerWidth;
const HEIGHT = globalThis.innerHeight;
let rect;
let measure;

beforeEach(() => {
  rect = { top: 200, bottom: 220, left: 100, right: 116, width: 16, height: 20 };
  measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rect);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function openTip(props = {}) {
  const view = render(
    <div data-testid="pane">
      <InfoTip text="Help" {...props} />
      <button type="button" data-testid="outside">Outside</button>
    </div>,
  );
  fireEvent.click(screen.getByTestId('infotip-trigger'));
  return view;
}

const popover = () => screen.queryByTestId('infotip-popover');

describe('InfoTip — where the popover lands', () => {
  it('stands an above popover on the trigger, its own height left to the browser', () => {
    openTip();
    expect(popover().style.bottom).toBe(`${HEIGHT - 200 + 6}px`);
    expect(popover().style.top).toBe('auto');
    expect(popover().style.left).toBe('100px');
  });

  it.each([
    ['off the left edge', -40, '8px'],
    ['off the right edge', 5000, `${WIDTH - 320 - 8}px`],
  ])('keeps a trigger %s on screen', (name, left, expected) => {
    rect = { ...rect, left };
    openTip({ position: 'below' });
    expect(popover().style.left).toBe(expected);
  });

  it('moves to the other side of the trigger when the position prop changes while open', () => {
    const view = openTip({ position: 'below' });
    expect(popover().style.top).toBe('226px');
    view.rerender(
      <div data-testid="pane">
        <InfoTip text="Help" position="above" />
        <button type="button" data-testid="outside">Outside</button>
      </div>,
    );
    expect(popover().style.top).toBe('auto');
    expect(popover().style.bottom).toBe(`${HEIGHT - 200 + 6}px`);
  });

  it.each([
    ['the window resizes', () => fireEvent(globalThis, new Event('resize'))],
    ['a pane inside the page scrolls', () => fireEvent.scroll(screen.getByTestId('pane'))],
  ])('follows its trigger when %s', (name, move) => {
    openTip({ position: 'below' });
    rect = { ...rect, bottom: 320 };
    move();
    expect(popover().style.top).toBe('326px');
  });
});

describe('InfoTip — what the open popover listens to', () => {
  it('closes for a touch outside, and not for one on its trigger', () => {
    openTip();
    fireEvent.touchStart(screen.getByTestId('infotip-trigger'));
    fireEvent.mouseDown(screen.getByTestId('infotip-trigger'));
    expect(popover()).toBeInTheDocument();
    fireEvent.touchStart(screen.getByTestId('outside'));
    expect(popover()).toBeNull();
  });

  it('measures nothing once it has closed', () => {
    openTip();
    fireEvent.click(screen.getByTestId('infotip-trigger'));
    measure.mockClear();
    fireEvent.scroll(screen.getByTestId('pane'));
    fireEvent(globalThis, new Event('resize'));
    expect(measure).not.toHaveBeenCalled();
  });

  it('takes its document listeners off again when it closes', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    openTip();
    fireEvent.click(screen.getByTestId('infotip-trigger'));
    const outside = (calls) => calls.filter(([type]) => type === 'mousedown' || type === 'touchstart');
    expect(outside(removed.mock.calls)).toHaveLength(2);
    outside(added.mock.calls).forEach(([type, listener]) => {
      expect(removed).toHaveBeenCalledWith(type, listener);
    });
  });
});
