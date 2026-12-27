/**
 * The pull-down inside `WindowControl` (Fell F5e, docs/engineering/screen-spec.md §6.4): on desktop and tablet its block
 * heads the open window menu, OUTSIDE the listbox; on a phone it is a non-modal popover on a chevron after the `›`.
 *
 * <p><b>What breaks if these fail:</b> the block lands inside the listbox (whose children must be options), the phone's
 * chevron stops reporting its state, Escape or an outside press leaves the popover open, or an open pull-down hands
 * focus to `<body>`.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import {
  render, screen, fireEvent, within,
} from '@testing-library/react';
import WindowControl from '../components/map/WindowControl.jsx';
import { mockOpenGuide } from './guideContextMock.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const EVENTS = [
  {
    id: 'solar:2026-09-02:SUNRISE', kind: 'solar', eventType: 'SUNRISE', date: '2026-09-02', label: 'Today', time: '06:30', bestRating: 3, scored: true, badges: [],
  },
  {
    id: 'solar:2026-09-02:SUNSET', kind: 'solar', eventType: 'SUNSET', date: '2026-09-02', label: 'Tonight', time: '19:45', bestRating: 4, scored: true, badges: [],
  },
];
const CONTENT = <p data-testid="pd-content">Golden hour 19:00-19:45</p>;

function draw(pulldown) {
  return render(
    <WindowControl events={EVENTS} activeIndex={1} onSelect={() => {}} onOpenWindowPanel={() => {}} pulldown={pulldown} />,
  );
}

describe('WindowControl pull-down, desktop (a block at the top of the menu)', () => {
  const desk = (extra = {}) => ({ content: CONTENT, phone: false, open: false, onOpenChange: vi.fn(), ...extra });

  it('draws no chevron and no block at rest', () => {
    draw(desk());
    expect(screen.queryByTestId('wf-win-pull')).toBeNull();
    expect(screen.queryByTestId('pd-content')).toBeNull();
  });

  it('heads the open menu, outside the listbox, and leaves the listbox options unchanged', () => {
    draw(desk());
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const menu = screen.getByTestId('wf-win-menu');
    const listbox = screen.getByTestId('wf-win-listbox');
    const block = screen.getByTestId('pd-content');
    expect(menu).toContainElement(block);
    expect(listbox).not.toContainElement(block);
    expect(block.compareDocumentPosition(listbox) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(listbox).getAllByRole('option')).toHaveLength(EVENTS.length);
  });

  it('draws nothing extra when there is no pull-down content', () => {
    draw(null);
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.queryByTestId('pd-content')).toBeNull();
    expect(within(screen.getByTestId('wf-win-listbox')).getAllByRole('option')).toHaveLength(EVENTS.length);
  });
});

describe('WindowControl pull-down, phone (a popover on the stepper)', () => {
  const phone = (extra = {}) => ({ content: CONTENT, phone: true, open: false, onOpenChange: vi.fn(), ...extra });

  it('draws a chevron that reports it is collapsed, and no popover', () => {
    draw(phone());
    const door = screen.getByTestId('wf-win-pull');
    expect(door).toHaveAttribute('aria-expanded', 'false');
    expect(door).not.toHaveAttribute('aria-controls');
    expect(door).toHaveAccessibleName('More about this window');
    expect(screen.queryByTestId('wf-win-pulldown')).toBeNull();
  });

  it('asks the host to open on a press, and to close on the next', () => {
    const onOpenChange = vi.fn();
    const { rerender } = draw(phone({ onOpenChange }));
    fireEvent.click(screen.getByTestId('wf-win-pull'));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    rerender(
      <WindowControl
        events={EVENTS}
        activeIndex={1}
        onSelect={() => {}}
        onOpenWindowPanel={() => {}}
        pulldown={phone({ open: true, onOpenChange })}
      />,
    );
    fireEvent.click(screen.getByTestId('wf-win-pull'));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('open: a non-modal group the chevron controls, holding the block', () => {
    draw(phone({ open: true }));
    const door = screen.getByTestId('wf-win-pull');
    const popover = screen.getByTestId('wf-win-pulldown');
    expect(door).toHaveAttribute('aria-expanded', 'true');
    expect(door).toHaveAttribute('aria-controls', popover.id);
    expect(popover).toHaveAttribute('role', 'group');
    expect(popover).not.toHaveAttribute('aria-modal');
    expect(within(popover).getByTestId('pd-content')).toBeInTheDocument();
  });

  it('an outside press asks the host to close it; a press inside does not', () => {
    const onOpenChange = vi.fn();
    draw(phone({ open: true, onOpenChange }));
    fireEvent.mouseDown(screen.getByTestId('pd-content'));
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.body);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a close that leaves focus on <body> hands it back to the chevron', () => {
    const { rerender } = draw(phone({ open: true }));
    screen.getByTestId('pd-content');
    expect(document.activeElement).toBe(document.body);
    rerender(
      <WindowControl
        events={EVENTS}
        activeIndex={1}
        onSelect={() => {}}
        onOpenWindowPanel={() => {}}
        pulldown={phone({ open: false })}
      />,
    );
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-pull'));
  });

  it('arrow keys inside the popover do not step the window', () => {
    const onSelect = vi.fn();
    render(
      <WindowControl
        events={EVENTS}
        activeIndex={1}
        onSelect={onSelect}
        onOpenWindowPanel={() => {}}
        pulldown={{
          content: <p className="wf-pulldown" data-testid="pd-own">x</p>, phone: true, open: true, onOpenChange: vi.fn(),
        }}
      />,
    );
    fireEvent.keyDown(screen.getByTestId('pd-own'), { key: 'ArrowLeft' });
    expect(onSelect).not.toHaveBeenCalled();
    expect(mockOpenGuide).not.toHaveBeenCalled();
  });
});
