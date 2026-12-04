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
    <button type="button" data-testid="stub-window" data-older={`${p.canLoadOlder}|${p.olderDayLabel}|${p.emptyOlderDayLabel}|${p.olderDayLoadingLabel}`} data-x={p.x}>
      window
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
vi.mock('../components/map/BigSeasLine.jsx', () => ({
  default: (p) => <div data-testid="stub-bigseas" data-k={p.k} />,
}));
vi.mock('../components/map/MapTopicChips.jsx', () => ({
  default: (p) => <div data-testid="stub-topics" data-k={p.k} />,
}));
vi.mock('../components/map/MapWarningChips.jsx', () => ({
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
    bigSeas: { k: 'bs' },
    topics: { k: 'tp' },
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
    expect(order()).toEqual(['stub-window', 'stub-bestbet', 'stub-bigseas', 'stub-topics', 'stub-warnings']);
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

  it('passes the big-seas props through', () => {
    render(<MapTopLeftChrome {...props()} />);
    expect(screen.getByTestId('stub-bigseas').dataset.k).toBe('bs');
  });

  it('passes the topic props through', () => {
    render(<MapTopLeftChrome {...props()} />);
    expect(screen.getByTestId('stub-topics').dataset.k).toBe('tp');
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
    expect(order().slice(-2)).toEqual(['stub-warnings', 'stub-lens']);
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
