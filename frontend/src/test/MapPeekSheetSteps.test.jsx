import { createRef } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import MapPeekSheet, { OtherWindowValue, MapPeekWindowsSection } from '../components/map/MapPeekSheet.jsx';

afterEach(cleanup);

const noop = () => {};

/** The sheet beside a stand-in fallback target, so a rescue is something a test can see. */
function Host({ fb, ...props }) {
  return (
    <>
      <button ref={fb} type="button">fallback target</button>
      <MapPeekSheet onPressWindows={noop} onPressLayers={noop} fallbackFocusRef={fb} {...props} />
    </>
  );
}

function rig(props) {
  const fb = createRef();
  const view = render(<Host fb={fb} {...props} />);
  const focusSpy = vi.spyOn(fb.current, 'focus');
  return {
    fb,
    focusSpy,
    rerender: (next) => view.rerender(<Host fb={fb} {...next} />),
  };
}

const layersButton = () => screen.getByRole('button', { name: 'Layers' });
const windowsButton = () => screen.getByRole('button', { name: /^Other windows/ });
const tideButton = () => screen.getByRole('button', { name: /^Tide/ });

describe('MapPeekSheet focus rescue when the button row is removed', () => {
  it('hands focus to the fallback target when a row button held it', () => {
    const { fb, focusSpy, rerender } = rig({ askMode: 'expanded' });
    layersButton().focus();
    rerender({ askMode: 'minimised' });
    expect(fb.current).toHaveFocus();
    expect(focusSpy).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it('leaves focus alone when nothing inside the row held it', () => {
    const { focusSpy, rerender } = rig({ askMode: 'expanded' });
    rerender({ askMode: 'minimised' });
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
  });

  it('leaves focus alone when a control outside the row held it', () => {
    const { fb, focusSpy, rerender } = rig({ askMode: 'expanded' });
    fb.current.focus();
    focusSpy.mockClear();
    rerender({ askMode: 'minimised' });
    expect(focusSpy).not.toHaveBeenCalled();
    expect(fb.current).toHaveFocus();
  });

  it('rescues once: a later render with focus on the body does not rescue again', () => {
    const { focusSpy, rerender } = rig({ askMode: 'expanded' });
    layersButton().focus();
    rerender({ askMode: 'minimised' });
    document.activeElement.blur();
    rerender({ askMode: 'minimised', section: null });
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(document.body).toHaveFocus();
  });

  it('does not rescue when something else took focus in the same commit', () => {
    const { focusSpy, rerender } = rig({ askMode: 'expanded' });
    layersButton().focus();
    rerender({ askMode: 'minimised', ask: <input aria-label="taker" ref={(el) => el?.focus()} /> });
    expect(screen.getByRole('textbox', { name: 'taker' })).toHaveFocus();
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['no fallback ref', undefined],
    ['an empty fallback ref', { current: null }],
  ])('does not throw with %s', (_label, fallbackFocusRef) => {
    const view = render(<MapPeekSheet onPressWindows={noop} onPressLayers={noop} askMode="expanded" fallbackFocusRef={fallbackFocusRef} />);
    layersButton().focus();
    expect(() => view.rerender(
      <MapPeekSheet onPressWindows={noop} onPressLayers={noop} askMode="minimised" fallbackFocusRef={fallbackFocusRef} />,
    )).not.toThrow();
    expect(document.body).toHaveFocus();
  });
});

describe('MapPeekSheet focus rescue when the open body is removed', () => {
  const body = <button type="button">inside body</button>;

  it('hands focus to the fallback target when a control in the body held it', () => {
    const { fb, focusSpy, rerender } = rig({ section: 'lay', layersBody: body });
    screen.getByRole('button', { name: 'inside body' }).focus();
    rerender({ section: null, layersBody: body });
    expect(fb.current).toHaveFocus();
    expect(focusSpy).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it('leaves focus alone when nothing in the body held it', () => {
    const { focusSpy, rerender } = rig({ section: 'lay', layersBody: body });
    rerender({ section: null, layersBody: body });
    expect(focusSpy).not.toHaveBeenCalled();
  });
});

describe('MapPeekSheet mounts only the open section body', () => {
  const bodies = {
    windowsBody: <p>windows body</p>,
    tideBody: <p>tide body</p>,
    layersBody: <p>layers body</p>,
  };

  it.each([
    ['win', 'windows body'],
    ['tide', 'tide body'],
    ['lay', 'layers body'],
  ])('with section %s only %s is in the document', (section, text) => {
    render(<MapPeekSheet section={section} onPressWindows={noop} onPressLayers={noop} onPressTide={noop} tideVisible {...bodies} />);
    const inDocument = ['windows body', 'tide body', 'layers body'].filter((t) => screen.queryByText(t));
    expect(inDocument).toEqual([text]);
  });
});

describe('MapPeekSheet button state', () => {
  const baseProps = { onPressWindows: noop, onPressLayers: noop, onPressTide: noop, tideVisible: true };

  it.each([
    ['win', [true, false, false]],
    ['tide', [false, true, false]],
    ['lay', [false, false, true]],
    [null, [false, false, false]],
  ])('with section %s marks the windows, tide and layers buttons on as %j', (section, expected) => {
    render(<MapPeekSheet section={section} {...baseProps} />);
    const buttons = [windowsButton(), tideButton(), layersButton()];
    expect(buttons.map((b) => b.classList.contains('wf-map-peek-btn-on'))).toEqual(expected);
    expect(buttons.map((b) => b.getAttribute('aria-expanded'))).toEqual(expected.map(String));
  });

  it('adds the pulse class to the tide button only while pulsing', () => {
    const view = render(<MapPeekSheet section={null} {...baseProps} tidePulse />);
    expect(tideButton()).toHaveClass('wf-map-peek-btn', 'wf-map-peek-btn-tide', 'wf-map-peek-btn-pulse');
    view.rerender(<MapPeekSheet section={null} {...baseProps} tidePulse={false} />);
    expect(tideButton()).not.toHaveClass('wf-map-peek-btn-pulse');
  });
});

describe('MapPeekSheet button presses', () => {
  it.each([
    ['windows', windowsButton, 'onPressWindows'],
    ['tide', tideButton, 'onPressTide'],
    ['layers', layersButton, 'onPressLayers'],
  ])('the %s button focuses itself without scrolling, then calls its handler with the click', (_name, find, prop) => {
    const handler = vi.fn(() => expect(find()).toHaveFocus());
    render(<MapPeekSheet section={null} onPressWindows={noop} onPressLayers={noop} onPressTide={noop} tideVisible {...{ [prop]: handler }} />);
    const button = find();
    const focusSpy = vi.spyOn(button, 'focus');
    fireEvent.click(button);
    expect(focusSpy).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].type).toBe('click');
  });

  it('a press with no handler still focuses the button and does not throw', () => {
    // The handler is omitted on purpose, to prove the optional call is safe.
    render(<MapPeekSheet section={null} onPressWindows={undefined} onPressLayers={noop} />);
    expect(() => fireEvent.click(windowsButton())).not.toThrow();
    expect(windowsButton()).toHaveFocus();
  });
});

describe('OtherWindowValue night rows', () => {
  const night = { label: 'Tonight', dayLabel: 'Tonight', kind: 'astro', eventType: 'ASTRO' };

  it('draws the best figure for a scored night with a rating', () => {
    render(<OtherWindowValue row={{ ...night, scored: true, bestRating: 4 }} />);
    expect(screen.getByTestId('wf-map-peek-other-best')).toHaveTextContent('best Worth it');
  });

  it('draws nothing for a night that is not scored, even with a rating', () => {
    render(<OtherWindowValue row={{ ...night, scored: false, bestRating: 4 }} />);
    expect(screen.queryByTestId('wf-map-peek-other-best')).toBeNull();
  });

  it('draws nothing for a scored night with no rating', () => {
    render(<OtherWindowValue row={{ ...night, scored: true, bestRating: null }} />);
    expect(screen.queryByTestId('wf-map-peek-other-best')).toBeNull();
  });
});

describe('MapPeekWindowsSection rows', () => {
  const D = '2026-12-02';
  const aurora = (id, extra = {}) => ({
    id, kind: 'aur', eventType: 'AURORA', date: D, label: 'Tonight', dayLabel: 'Tonight', time: '22:00',
    scored: false, bestRating: null, ...extra,
  });
  const solar = (id, extra = {}) => ({
    id, kind: 'solar', eventType: 'SUNSET', date: D, label: 'Tue', dayLabel: 'Tue 2', time: '16:00', ...extra,
  });
  const renderSection = (props) => render(
    <MapPeekWindowsSection heading="Heading" onSelect={noop} {...props} />,
  );

  it('passes the aurora alert to the chip of a later row', () => {
    renderSection({
      rows: [aurora('a1')], auroraAlertNight: D, auroraAlertLevel: 'STRONG',
    });
    expect(screen.getByText('Aurora')).toHaveAttribute('data-aurora-level', 'strong');
  });

  it('passes the aurora alert to the chip of a past row', () => {
    renderSection({
      rows: [aurora('a1', { past: true })], auroraAlertNight: D, auroraAlertLevel: 'STRONG',
    });
    expect(screen.getByText('Aurora')).toHaveAttribute('data-aurora-level', 'strong');
  });

  it('marks only the active later row selected and on', () => {
    renderSection({ rows: [solar('s1'), solar('s2')], activeId: 's2' });
    const [first, second] = within(screen.getByRole('listbox', { name: 'Choose an event' })).getAllByRole('option');
    expect([first.getAttribute('aria-selected'), second.getAttribute('aria-selected')]).toEqual(['false', 'true']);
    expect([first.className, second.className]).toEqual(['wf-map-peek-wr', 'wf-map-peek-wr on']);
  });

  it('marks only the active past row selected and on', () => {
    renderSection({ rows: [solar('p1', { past: true }), solar('p2', { past: true })], activeId: 'p1' });
    const [first, second] = within(screen.getByRole('listbox', { name: 'Choose an event' })).getAllByRole('option');
    expect([first.getAttribute('aria-selected'), second.getAttribute('aria-selected')]).toEqual(['true', 'false']);
    expect([first.className, second.className]).toEqual(['wf-map-peek-wr on', 'wf-map-peek-wr']);
  });

  it('calls onSelect with the pressed past row', () => {
    const onSelect = vi.fn();
    const row = solar('p1', { past: true });
    renderSection({ rows: [row], onSelect });
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Choose an event' })).getByRole('option'));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(row);
  });
});
