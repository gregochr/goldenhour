/**
 * `MapTopLeftChrome` in isolation (code-quality-plan.md §4.1, Phase 2f-5): the window control's portal versus inline
 * mount, child order, the lens and Find rows' gates and callbacks, the event-keyed warning chips and the chrome ref.
 * The MapView suites pin the real mounts.
 */
import { describe, it, expect, vi } from 'vitest';
import { useState, createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../components/map/WindowControl.jsx', () => ({
  default: (p) => (
    <button
      type="button"
      data-testid="stub-window"
      data-older={`${p.canLoadOlder}|${p.olderDayLabel}|${p.emptyOlderDayLabel}|${p.olderDayLoadingLabel}`}
      data-x={p.x}
      data-pulldown={p.pulldown ? `${p.pulldown.phone}|${p.pulldown.open}` : 'none'}
      onClick={() => p.pulldown?.onOpenChange(true)}
    >
      window
      {p.pulldown?.content}
    </button>
  ),
}));
vi.mock('../components/map/MapBestBetWhy.jsx', () => ({
  default: (p) => (
    <button type="button" data-testid="stub-bestbet" data-open={String(p.open)} onClick={p.onToggle}>
      {p.pick?.name}
    </button>
  ),
}));
vi.mock('../components/map/MapPulldownBlock.jsx', () => ({
  default: (p) => (
    <span data-testid="stub-pulldown" data-light={String(p.light?.place)} data-seas={p.bigSeas.k}>
      <button type="button" data-testid="stub-origin-press" onClick={p.onOriginPress}>o</button>
      {p.origin}
    </span>
  ),
  pulldownHasContent: (p) => p.bigSeas.k !== 'none',
}));
vi.mock('../components/map/MapWarningChips.jsx', () => ({
  MapWarningStale: (p) => <div data-testid="stub-stale" data-event={p.event} />,
  default: function StubWarnings(p) {
    const [mountId] = useState(() => Math.random());
    return <div data-testid="stub-warnings" data-mount={mountId} data-event={p.event} data-open={p.openId} />;
  },
}));
vi.mock('../components/map/MapWarningLens.jsx', () => ({
  default: (p) => <div data-testid="stub-lens" data-region={p.regionId} ref={p.ref} tabIndex={-1} />,
}));

import MapTopLeftChrome from '../components/map/MapTopLeftChrome.jsx';

function props(over = {}) {
  return {
    chromeTlRef: undefined,
    windowSlot: null,
    windowControl: { x: 'wc' },
    olderDay: {
      canLoad: true, label: 'Tue 3', emptyLabel: 'Mon 2', loadingLabel: 'Sun 1',
    },
    bestBet: { pick: { name: 'Pick A' }, open: true, onToggle: vi.fn() },
    pulldown: {
      phone: false,
      open: false,
      onOpenChange: vi.fn(),
      light: { place: 'Near' },
      origin: null,
      bigSeas: { k: 'bs' },
    },
    warnings: { eventKey: 'e1', event: 'e1', openId: 'w9' },
    lens: null,
    find: {
      area: null, onClearArea: vi.fn(), note: null, onDismissNote: vi.fn(),
    },
    ...over,
  };
}

const order = () => Array.from(screen.getByTestId('wf-map-chrome-tl').children).map((c) => c.dataset.testid);
const FIND = {
  area: null, onClearArea: vi.fn(), note: null, onDismissNote: vi.fn(),
};

describe('MapTopLeftChrome', () => {
  it('mounts the window control inline first, then the rows in order', () => {
    render(<MapTopLeftChrome {...props()} />);
    expect(order()).toEqual(['stub-window', 'stub-bestbet', 'stub-warnings', 'stub-stale']);
  });

  it('draws the whole-sky topics that are on as one line each, straight under the toolbar row (Fell F5j T3)', () => {
    const sky = [
      { type: 'NLC', name: 'NLC', wholeSky: true },
      { type: 'METEOR', name: 'Meteors', wholeSky: true },
    ];
    render(<MapTopLeftChrome {...props({ toolbar: (chips) => <div data-testid="stub-toolbar">{chips}</div>, topicSky: sky })} />);
    expect(order()).toEqual(['stub-toolbar', 'stub-stale', 'wf-topic-sky-stack', 'stub-window', 'stub-bestbet']);
    // The toolbar is handed the chips as its own items (weather-warnings-plan.md section 18).
    expect(screen.getByTestId('stub-toolbar')).toContainElement(screen.getByTestId('stub-warnings'));
    const lines = screen.getAllByTestId('wf-topic-skywide');
    expect(lines.map((l) => l.dataset.topicType)).toEqual(['NLC', 'METEOR']);
    expect(lines[0].textContent).toContain('NLC · sky-wide — every location');
  });

  it('draws no sky lines when no whole-sky topic is on', () => {
    render(<MapTopLeftChrome {...props({ toolbar: (chips) => <div data-testid="stub-toolbar">{chips}</div> })} />);
    expect(screen.queryByTestId('wf-topic-sky-stack')).toBeNull();
  });

  it('passes the window control props and the four older-day values to the control', () => {
    render(<MapTopLeftChrome {...props()} />);
    const w = screen.getByTestId('stub-window');
    expect(w.dataset.x).toBe('wc');
    expect(w.dataset.older).toBe('true|Tue 3|Mon 2|Sun 1');
  });

  it('passes the pick and open state to the best-bet line', () => {
    render(<MapTopLeftChrome {...props()} />);
    expect(screen.getByRole('button', { name: 'Pick A' }).dataset.open).toBe('true');
  });

  it('hands the control the pull-down block, built from the light and the big-seas line', () => {
    render(<MapTopLeftChrome {...props()} />);
    expect(screen.getByTestId('stub-window').dataset.pulldown).toBe('false|false');
    const block = screen.getByTestId('stub-pulldown');
    expect(block.dataset.light).toBe('Near');
    expect(block.dataset.seas).toBe('bs');
  });

  it('hands the control no pull-down while the block has nothing to show', () => {
    const p = props();
    p.pulldown.bigSeas = { k: 'none' };
    render(<MapTopLeftChrome {...p} />);
    expect(screen.getByTestId('stub-window').dataset.pulldown).toBe('none');
    expect(screen.queryByTestId('stub-pulldown')).toBeNull();
  });

  it('closes the pull-down after a press in its origin row, and passes the phone and open flags on', () => {
    const p = props();
    p.pulldown = { ...p.pulldown, phone: true, open: true, origin: <i>from Home</i> };
    render(<MapTopLeftChrome {...p} />);
    expect(screen.getByTestId('stub-window').dataset.pulldown).toBe('true|true');
    fireEvent.click(screen.getByTestId('stub-origin-press'));
    expect(p.pulldown.onOpenChange).toHaveBeenCalledWith(false);
  });

  it('parks focus on the stepper\'s chevron before the pull-down closes, so Find has a door to return to', () => {
    const p = props();
    p.pulldown = { ...p.pulldown, phone: true, open: true };
    render(
      <>
        <button type="button" data-testid="wf-win-pull">chevron</button>
        <MapTopLeftChrome {...p} />
      </>,
    );
    fireEvent.click(screen.getByTestId('stub-origin-press'));
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-pull'));
  });

  it('passes the warning props through, without the key', () => {
    render(<MapTopLeftChrome {...props()} />);
    const w = screen.getByTestId('stub-warnings');
    expect(w.dataset.event).toBe('e1');
    expect(w.dataset.open).toBe('w9');
  });

  it('presses the best-bet toggle', () => {
    const p = props();
    render(<MapTopLeftChrome {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pick A' }));
    expect(p.bestBet.onToggle).toHaveBeenCalledTimes(1);
  });

  it('portals the window control into the slot', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    render(<MapTopLeftChrome {...props({ windowSlot: slot })} />);
    const w = screen.getByTestId('stub-window');
    expect(slot.contains(w)).toBe(true);
    expect(screen.getByTestId('wf-map-chrome-tl').contains(w)).toBe(false);
    slot.remove();
  });

  it('bubbles events from the portalled control to a parent', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const onKeyDown = vi.fn();
    render(
      <div role="presentation" onKeyDown={onKeyDown}>
        <MapTopLeftChrome {...props({ windowSlot: slot })} />
      </div>,
    );
    fireEvent.keyDown(screen.getByTestId('stub-window'), { key: 'Escape' });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    slot.remove();
  });

  it('draws no lens strip without a lens', () => {
    render(<MapTopLeftChrome {...props()} />);
    expect(screen.queryByTestId('stub-lens')).toBeNull();
  });

  it('draws the lens strip after the warning chips and passes its props', () => {
    render(<MapTopLeftChrome {...props({ lens: { stripRef: createRef(), regionId: 7 } })} />);
    expect(order().slice(-3)).toEqual(['stub-warnings', 'stub-stale', 'stub-lens']);
    expect(screen.getByTestId('stub-lens').dataset.region).toBe('7');
  });

  it('hands the lens strip its ref', () => {
    const stripRef = createRef();
    render(<MapTopLeftChrome {...props({ lens: { stripRef, regionId: 7 } })} />);
    expect(stripRef.current).toBe(screen.getByTestId('stub-lens'));
  });

  it('draws the Find rows last, area before note', () => {
    const find = { ...FIND, area: { name: 'Lakes' }, note: { text: 'n' } };
    render(<MapTopLeftChrome {...props({ find })} />);
    expect(order().slice(-2)).toEqual(['map-find-area', 'map-find-note']);
  });

  it('shows the Find-area row with its name and no note', () => {
    render(<MapTopLeftChrome {...props({ find: { ...FIND, area: { name: 'Lakes' } } })} />);
    expect(screen.getByTestId('map-find-area').textContent).toContain('Showing Lakes');
    expect(screen.queryByTestId('map-find-note')).toBeNull();
  });

  it('clears the Find area from its button', () => {
    const find = { ...FIND, area: { name: 'Lakes' }, onClearArea: vi.fn() };
    render(<MapTopLeftChrome {...props({ find })} />);
    fireEvent.click(screen.getByRole('button', { name: /clear/ }));
    expect(find.onClearArea).toHaveBeenCalledTimes(1);
  });

  it('shows the Find note with its text and no area row', () => {
    render(<MapTopLeftChrome {...props({ find: { ...FIND, note: { text: 'Relaxed the filter' } } })} />);
    expect(screen.queryByTestId('map-find-area')).toBeNull();
    expect(screen.getByTestId('map-find-note').textContent).toContain('Relaxed the filter');
  });

  it('dismisses the Find note from its button', () => {
    const find = { ...FIND, note: { text: 'n' }, onDismissNote: vi.fn() };
    render(<MapTopLeftChrome {...props({ find })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Find note' }));
    expect(find.onDismissNote).toHaveBeenCalledTimes(1);
  });

  it('keeps the warning chips mounted when the event is unchanged', () => {
    const { rerender } = render(<MapTopLeftChrome {...props()} />);
    const first = screen.getByTestId('stub-warnings').dataset.mount;
    rerender(<MapTopLeftChrome {...props()} />);
    expect(screen.getByTestId('stub-warnings').dataset.mount).toBe(first);
  });

  it('remounts the warning chips when the event changes', () => {
    const { rerender } = render(<MapTopLeftChrome {...props()} />);
    const first = screen.getByTestId('stub-warnings').dataset.mount;
    rerender(<MapTopLeftChrome {...props({ warnings: { eventKey: 'e2', event: 'e2' } })} />);
    expect(screen.getByTestId('stub-warnings').dataset.mount).not.toBe(first);
  });

  it('attaches the chrome ref to the group div', () => {
    const ref = createRef();
    render(<MapTopLeftChrome {...props({ chromeTlRef: ref })} />);
    expect(ref.current).toBe(screen.getByTestId('wf-map-chrome-tl'));
  });
});

describe('MapTopLeftChrome — clearing Find\'s area row', () => {
  const area = { name: 'Northumberland' };
  const draw = (onClearArea = vi.fn()) => render(
    <>
      <button type="button" data-testid="map-screen-find">Find</button>
      <MapTopLeftChrome {...props({ find: { ...FIND, area, onClearArea } })} />
    </>,
  );

  it('hands focus to Find before the row goes with it', () => {
    let heldAtClear = null;
    const onClearArea = vi.fn(() => { heldAtClear = document.activeElement; });
    draw(onClearArea);
    const clear = screen.getByTestId('map-find-area-clear');
    clear.focus();

    fireEvent.click(clear);

    expect(onClearArea).toHaveBeenCalledOnce();
    expect(heldAtClear).toBe(screen.getByTestId('map-screen-find'));
  });

  it('hands focus to the window control where there is no Find', () => {
    render(
      <>
        <button type="button" data-testid="wf-win-pull">window</button>
        <MapTopLeftChrome {...props({ find: { ...FIND, area, onClearArea: vi.fn() } })} />
      </>,
    );
    const clear = screen.getByTestId('map-find-area-clear');
    clear.focus();

    fireEvent.click(clear);

    expect(document.activeElement).toBe(screen.getByTestId('wf-win-pull'));
  });

  it('moves nothing when the button did not hold focus', () => {
    draw();

    fireEvent.click(screen.getByTestId('map-find-area-clear'));

    expect(document.activeElement).toBe(document.body);
  });
});

describe('MapTopLeftChrome as a map obstacle', () => {
  it('declares its CHILD ROWS as the obstacles, never its own box', () => {
    render(<MapTopLeftChrome {...props()} />);
    expect(screen.getByTestId('wf-map-chrome-tl')).toHaveAttribute('data-map-obstacle', 'rows');
  });
});
