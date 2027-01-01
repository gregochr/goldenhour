/**
 * Where `FiltersPopover` leaves the keyboard, pinned before the file was cut into pieces (frontend-debt-plan.md V3): on
 * opening, after a control removes itself, on Escape and on a press outside, by mouse, touch and keyboard, in a popover
 * and in the phone's sheet, under StrictMode as well.
 */
import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { appProps, Host, viewport } from './filtersPopoverHarness.jsx';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FiltersPopover from '../components/map/FiltersPopover.jsx';

const WIDTHS = [['popover', false], ['sheet', true]];
const testId = (id) => screen.getByTestId(id);
const chip = () => testId('wf-filters-chip');

/** The popover over a reader's own state, in StrictMode when asked. */
function host({ strict = false, ...props } = {}) {
  const calls = [];
  const element = <Host calls={calls} {...props} />;
  render(strict ? <StrictMode>{element}</StrictMode> : element);
  return calls;
}

/** How each input presses a control the reader has reached: a click, a tap, or Enter and Space from focus. */
const INPUTS = [
  ['mouse', (user, node) => user.click(node)],
  ['touch', (user, node) => user.pointer({ keys: '[TouchA]', target: node })],
  ['Enter', async (user, node) => { node.focus(); await user.keyboard('{Enter}'); }],
  ['Space', async (user, node) => { node.focus(); await user.keyboard(' '); }],
];

const CASES = WIDTHS.flatMap(([width, phone]) => INPUTS.map(([input, act]) => [width, input, phone, act]));

describe('FiltersPopover — opening', () => {
  it.each(INPUTS)('leaves the chip with focus when the popover opens by %s', async (_name, act) => {
    const user = userEvent.setup();
    const calls = host({ initial: { open: false } });

    await act(user, chip());

    expect(testId('wf-filters-panel')).toBeInTheDocument();
    expect(calls).toEqual([['onOpenChange', true]]);
    expect(chip()).toHaveFocus();
  });

  it('gives the phone sheet itself the focus when it opens, and the chip back when it closes', async () => {
    viewport.isMobile = true;
    const user = userEvent.setup();
    host({ initial: { open: false } });

    await user.click(chip());
    await waitFor(() => expect(testId('bottom-sheet')).toHaveFocus());
    await user.click(testId('bottom-sheet-close'));

    await waitFor(() => expect(chip()).toHaveFocus());
    expect(screen.queryByTestId('wf-filters-panel')).toBeNull();
  });
});

describe('FiltersPopover — a control that removes itself', () => {
  it.each(CASES)('after Clear all by %s width, %s: the first control has focus and the panel stays', async (_w, _i, phone, act) => {
    viewport.isMobile = phone;
    const user = userEvent.setup();
    const calls = host();

    await act(user, testId('clear-all-filters'));

    await waitFor(() => expect(testId('star-filter-1')).toHaveFocus());
    expect(screen.queryByTestId('clear-all-filters')).toBeNull();
    expect(calls).toEqual([['onClearAll']]);
    expect(testId('wf-filters-panel')).toBeInTheDocument();
  });

  it.each(CASES)('after the door line\'s Clear by %s width, %s: the first control has focus', async (_w, _i, phone, act) => {
    viewport.isMobile = phone;
    const user = userEvent.setup();
    const calls = host({ initial: { doorText: 'Showing 4 spots', activeCount: 2 } });

    await act(user, testId('wf-filters-door-lens-clear'));

    await waitFor(() => expect(testId('star-filter-1')).toHaveFocus());
    expect(screen.queryByTestId('wf-filters-door-lens')).toBeNull();
    expect(calls).toEqual([['doorClear']]);
  });

  it.each(WIDTHS)('moves the focus to the first control that is not disabled (%s)', async (_width, phone) => {
    viewport.isMobile = phone;
    const user = userEvent.setup();
    // With a door line first in the panel, its own Clear is the first control until it goes.
    host({ initial: { activeCount: 1, doorText: 'x' } });

    await user.click(testId('clear-all-filters'));

    await waitFor(() => expect(testId('star-filter-1')).toHaveFocus());
  });

  it('puts the focus on the door line\'s own Clear when Clear all left the door line standing', () => {
    const lens = { text: 'x', onClear: vi.fn() };
    const { rerender } = render(<FiltersPopover {...appProps({ activeCount: 1, doorLens: lens })} />);
    testId('clear-all-filters').focus();
    fireEvent.click(testId('clear-all-filters'));

    rerender(<FiltersPopover {...appProps({ activeCount: 0, doorLens: lens })} />);

    expect(testId('wf-filters-door-lens-clear')).toHaveFocus();
  });

  it('gives the first control the focus without scrolling to it', () => {
    const { rerender } = render(<FiltersPopover {...appProps({ activeCount: 1 })} />);
    const focus = vi.spyOn(testId('star-filter-1'), 'focus');
    testId('clear-all-filters').focus();
    fireEvent.click(testId('clear-all-filters'));

    rerender(<FiltersPopover {...appProps({ activeCount: 0 })} />);

    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('sends the focus to the chip after Clear all when the panel has closed', () => {
    const { rerender } = render(<FiltersPopover {...appProps({ activeCount: 1 })} />);
    testId('clear-all-filters').focus();
    fireEvent.click(testId('clear-all-filters'));

    rerender(<FiltersPopover {...appProps({ activeCount: 0, open: false })} />);

    expect(chip()).toHaveFocus();
  });

  it('keeps a focus the reader has moved by the time Clear all takes effect', () => {
    const { rerender } = render(<FiltersPopover {...appProps({ activeCount: 1 })} />);
    fireEvent.click(testId('clear-all-filters'));
    testId('dark-sky-filter-toggle').focus();

    rerender(<FiltersPopover {...appProps({ activeCount: 0 })} />);

    expect(testId('dark-sky-filter-toggle')).toHaveFocus();
  });

  it('takes the focus back from anywhere after the door line\'s Clear', () => {
    const lens = { text: 'x', onClear: vi.fn() };
    const { rerender } = render(<FiltersPopover {...appProps({ doorLens: lens })} />);
    fireEvent.click(testId('wf-filters-door-lens-clear'));
    testId('dark-sky-filter-toggle').focus();

    rerender(<FiltersPopover {...appProps({})} />);

    expect(testId('star-filter-1')).toHaveFocus();
  });

  it('moves focus once for one Clear: a second change of the same kind moves nothing', () => {
    const lens = { text: 'x', onClear: vi.fn() };
    const draw = (extra) => <FiltersPopover {...appProps(extra)} />;
    const { rerender } = render(draw({ doorLens: lens, activeCount: 1 }));
    fireEvent.click(testId('clear-all-filters'));
    rerender(draw({ doorLens: lens, activeCount: 0 }));
    fireEvent.click(testId('wf-filters-door-lens-clear'));
    rerender(draw({ activeCount: 0 }));
    document.activeElement.blur();

    rerender(draw({ doorLens: lens, activeCount: 1 }));
    rerender(draw({ activeCount: 0 }));

    expect(document.body).toHaveFocus();
  });

  it('a Clear whose callback drops the control at once still moves the focus (armed before the call)', () => {
    function draw(extra) {
      return <FiltersPopover {...appProps(extra)} />;
    }
    let view = null;
    // A caller that re-renders inside the callback, so the effect runs before the click handler returns.
    const onClearAll = vi.fn(() => { flushSync(() => view.rerender(draw({ activeCount: 0 }))); });
    view = render(draw({ activeCount: 1, onClearAll }));
    testId('clear-all-filters').focus();

    fireEvent.click(testId('clear-all-filters'));

    expect(testId('star-filter-1')).toHaveFocus();
  });

  it('the door line\'s Clear is armed before its callback too', () => {
    const draw = (extra) => <FiltersPopover {...appProps(extra)} />;
    let view = null;
    const lens = { text: 'x', onClear: vi.fn(() => { flushSync(() => view.rerender(draw({}))); }) };
    view = render(draw({ doorLens: lens }));
    testId('wf-filters-door-lens-clear').focus();

    fireEvent.click(testId('wf-filters-door-lens-clear'));

    expect(testId('star-filter-1')).toHaveFocus();
  });

  it.each([true, false])('works under StrictMode (phone %s)', async (phone) => {
    viewport.isMobile = phone;
    const user = userEvent.setup();
    host({ strict: true, initial: { doorText: 'x', activeCount: 2 } });

    await user.click(testId('wf-filters-door-lens-clear'));
    await waitFor(() => expect(testId('star-filter-1')).toHaveFocus());
    testId('dark-sky-filter-toggle').focus();
    await user.click(testId('clear-all-filters'));

    await waitFor(() => expect(testId('star-filter-1')).toHaveFocus());
  });
});

describe('FiltersPopover — closing', () => {
  it.each(WIDTHS)('Escape from a control closes once and gives the chip the focus (%s)', async (_width, phone) => {
    viewport.isMobile = phone;
    const user = userEvent.setup();
    const calls = host();
    testId('star-filter-4').focus();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(chip()).toHaveFocus());
    expect(calls).toEqual([['onOpenChange', false]]);
    expect(screen.queryByTestId('wf-filters-panel')).toBeNull();
  });

  it('Escape from the chip closes and leaves the chip focused', async () => {
    const user = userEvent.setup();
    const calls = host();
    chip().focus();

    await user.keyboard('{Escape}');

    expect(chip()).toHaveFocus();
    expect(calls).toEqual([['onOpenChange', false]]);
  });

  it('Escape with focus outside the panel does not take the focus to the chip', () => {
    render(<FiltersPopover {...appProps({})} />);

    fireEvent.keyDown(testId('wf-filters'), { key: 'Escape' });

    expect(chip()).not.toHaveFocus();
  });

  it('Escape is prevented while open and left alone while closed; other keys call nothing', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(<FiltersPopover {...appProps({ onOpenChange })} />);

    expect(fireEvent.keyDown(testId('star-filter-1'), { key: 'Enter' })).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(testId('star-filter-1'), { key: 'Escape' })).toBe(false);
    rerender(<FiltersPopover {...appProps({ onOpenChange, open: false })} />);
    expect(fireEvent.keyDown(testId('wf-filters'), { key: 'Escape' })).toBe(true);
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });

  it.each(WIDTHS)('stands down on Escape while a dialog outside the map pane is over it (%s)', (_width, phone) => {
    viewport.isMobile = phone;
    const onOpenChange = vi.fn();
    render(
      <>
        <div className="wf-map-tab"><FiltersPopover {...appProps({ onOpenChange })} /></div>
        <div role="dialog" aria-modal="true">elsewhere</div>
      </>,
    );
    testId('star-filter-1').focus();

    const handled = fireEvent.keyDown(testId('star-filter-1'), { key: 'Escape' });

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(handled).toBe(true);
    expect(testId('star-filter-1')).toHaveFocus();
  });

  it.each([['mouse'], ['touch']])('closes on a %s press outside the pane and takes no focus back', async (input) => {
    const user = userEvent.setup();
    const calls = [];
    render(<><button type="button">Elsewhere</button><Host calls={calls} /></>);
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    testId('star-filter-4').focus();

    await (input === 'mouse' ? user.click(elsewhere) : user.pointer({ keys: '[TouchA]', target: elsewhere }));

    expect(calls).toEqual([['onOpenChange', false]]);
    expect(chip()).not.toHaveFocus();
    expect(screen.queryByTestId('wf-filters-panel')).toBeNull();
  });

  it('keeps the popover open on a press inside the map frame, and asks nothing of a closed one', async () => {
    const user = userEvent.setup();
    const calls = [];
    render(
      <div data-testid="map-container">
        <button type="button">On the map</button>
        <Host calls={calls} />
      </div>,
    );

    await user.click(screen.getByRole('button', { name: 'On the map' }));

    expect(calls).toEqual([]);
  });

  it('presses on the chip close and open once each', async () => {
    const user = userEvent.setup();
    const calls = host();

    await user.click(chip());
    await user.click(chip());

    expect(calls).toEqual([['onOpenChange', false], ['onOpenChange', true]]);
  });

  it('closing from the sheet\'s backdrop asks for closed only', async () => {
    viewport.isMobile = true;
    const user = userEvent.setup();
    const calls = host();

    await user.click(testId('bottom-sheet-overlay'));

    expect(calls).toEqual([['onOpenChange', false]]);
  });
});

describe('FiltersPopover — the phone sheet\'s own set-up', () => {
  beforeEach(() => { viewport.isMobile = true; });

  it('keeps the close button\'s strip clear above the rows', () => {
    render(<FiltersPopover {...appProps({})} />);

    expect(testId('bottom-sheet-strip')).toBeInTheDocument();
  });

  it('never measures the sheet\'s panel against the map frame', () => {
    render(<div className="wf-map-tab"><div><FiltersPopover {...appProps({})} /></div></div>);

    expect(testId('wf-filters-panel').style.getPropertyValue('--wf-fit-room')).toBe('');
  });

  it('hands the focus to the caller\'s fallback when what opened the sheet has gone', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    const fallback = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const draw = (open) => (
      <FiltersPopover {...appProps({ open, chipHidden: true, restoreFallback: () => fallback })} />
    );
    const { rerender } = render(draw(true));
    await waitFor(() => expect(testId('bottom-sheet')).toHaveFocus());

    opener.remove();
    rerender(draw(false));

    await waitFor(() => expect(fallback).toHaveFocus());
    fallback.remove();
  });
});

describe('FiltersPopover as a map obstacle', () => {
  it('declares its open panel', () => {
    host({ initial: { open: true } });
    expect(testId('wf-filters-panel')).toHaveAttribute('data-map-obstacle', 'box');
  });
});
