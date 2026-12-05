/**
 * `MapDrilldown` in isolation (code-quality-plan.md §4.1, Phase 2f-4): what mounts when, the region/window fork, the
 * three slot shapes, the note fork and the order of each callback's writes. The MapView suites pin the real mounts.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../components/map/MapBestBetWhy.jsx', () => ({
  MapBestBetPanel: ({ pick, onClose }) => (
    <button type="button" data-testid="stub-best-bet" onClick={onClose}>{pick.headline}</button>
  ),
}));
vi.mock('../components/map/MapRegionPanel.jsx', () => ({
  default: (p) => (
    <div
      data-testid="stub-region-panel"
      data-region={p.region.name}
      data-locations={p.locations.map((l) => l.name).join(',')}
      data-gloss={p.gloss ? p.gloss.headline : ''}
      data-picks={p.picks ? String(p.picks.places) : 'none'}
    >
      {p.outsideSlot}
      {p.actionsSlot}
      {p.footerSlot}
      <button type="button" data-testid="stub-region-back" onClick={p.onBack} />
      <button type="button" data-testid="stub-region-close" onClick={p.onClose} />
      <button type="button" data-testid="stub-region-zoom" onClick={() => p.onZoomToRegion('Zoomed')} />
      <button type="button" data-testid="stub-region-sheet" onClick={() => p.onOpenLocationSheet({ id: 7 })} />
    </div>
  ),
}));
vi.mock('../components/map/MapWindowPanel.jsx', () => ({
  default: (p) => (
    <div
      data-testid="stub-window-panel"
      data-note={p.note}
      data-strong={p.noteStrong ?? ''}
      data-verdict={p.verdict ? p.verdict.regionName ?? 'yes' : 'none'}
      data-scope-area={String(p.scopeIsArea)}
      data-focus={p.focusRegion ?? ''}
    >
      <button type="button" data-testid="stub-window-close" onClick={p.onClose} />
      <button type="button" data-testid="stub-window-select" onClick={() => p.onSelectRegion({ name: 'Picked' })} />
    </div>
  ),
}));
vi.mock('../components/subregions/SubRegionActions.jsx', () => ({
  SubRegionStatusLine: ({ testId }) => <span data-testid={testId} />,
  SubRegionActionButton: ({ testId }) => <span data-testid={testId} />,
}));
vi.mock('../components/subregions/SubRegionDoors.jsx', () => ({
  RegionDoor: (p) => <span data-testid="stub-region-door" data-places={p.places} data-subs={p.subRegionCount} />,
  AllDoor: (p) => <span data-testid="stub-all-door" data-x={p.x} />,
}));

import MapDrilldown from '../components/map/MapDrilldown.jsx';

const EVENT = { id: 'ev1', kind: 'solar', date: '2026-12-05', eventType: 'SUNRISE' };
const NIGHT = { id: 'ev2', kind: 'astro', date: '2026-12-05', eventType: 'ASTRO' };
const REGION_ROW = { name: 'Northumberland' };

function build(overrides = {}) {
  const calls = [];
  const winPillRef = { current: { focus: () => calls.push('focus') } };
  const props = {
    activeMapEvent: EVENT,
    windowPanelOpen: true,
    bestBet: { shown: false, pick: { headline: 'Go north' }, onClose: vi.fn() },
    region: {
      row: null,
      points: [
        { id: 1, name: 'Bamburgh', rid: 'Northumberland', r: [4] },
        { id: 2, name: 'Elsewhere', rid: 'Cumbria', r: [5] },
      ],
      driveMap: new Map(),
      scoreIndex: null,
      tideIndex: null,
      glossIndex: null,
      picks: null,
      doorFacts: null,
      winPillRef,
      onSetRegion: vi.fn((v) => calls.push(`region:${v}`)),
      onSetReturnTo: vi.fn((v) => calls.push(`returnTo:${v}`)),
      onClose: vi.fn(),
      onJumpToRegion: vi.fn((v) => calls.push(`jump:${v}`)),
      onOpenLocationSheet: vi.fn(),
    },
    window: {
      rows: [],
      verdicts: new Map(),
      regionPicks: null,
      scopeIsArea: false,
      reachVerdictSource: null,
      focusRegion: null,
      onClose: vi.fn(),
      onSetRegion: vi.fn((v) => calls.push(`region:${v}`)),
    },
    ...overrides,
  };
  return { props, calls };
}

function mount(overrides) {
  const built = build(overrides);
  render(<MapDrilldown {...built.props} />);
  return built;
}

function summary(over) {
  return {
    places: 0, allowedPlaces: 0, outsidePlaces: [], subRegions: [], pickedNames: [], ...over,
  };
}

describe('MapDrilldown mounting', () => {
  it('mounts nothing while closed', () => {
    mount({ windowPanelOpen: false });
    expect(screen.queryByTestId('stub-window-panel')).toBeNull();
    expect(screen.queryByTestId('stub-region-panel')).toBeNull();
    expect(screen.queryByTestId('stub-best-bet')).toBeNull();
  });

  it('mounts neither level without an active event, even when open', () => {
    const { props } = build({ activeMapEvent: null });
    props.region.row = REGION_ROW;
    render(<MapDrilldown {...props} />);
    expect(screen.queryByTestId('stub-window-panel')).toBeNull();
    expect(screen.queryByTestId('stub-region-panel')).toBeNull();
  });

  it('mounts the Best bet panel when shown, ahead of the levels, and closes it', () => {
    const { props } = mount({
      bestBet: { shown: true, pick: { headline: 'Go north' }, onClose: vi.fn() },
    });
    fireEvent.click(screen.getByTestId('stub-best-bet'));
    expect(props.bestBet.onClose).toHaveBeenCalledTimes(1);
    const order = Array.from(document.body.querySelectorAll('[data-testid]')).map((n) => n.dataset.testid);
    expect(order.indexOf('stub-best-bet')).toBeLessThan(order.indexOf('stub-window-panel'));
  });

  it('mounts the window panel when no region is open, and the region panel when one is', () => {
    const first = render(<MapDrilldown {...build().props} />);
    expect(screen.getByTestId('stub-window-panel')).toBeTruthy();
    expect(screen.queryByTestId('stub-region-panel')).toBeNull();
    first.unmount();
    const { props } = build();
    props.region.row = REGION_ROW;
    render(<MapDrilldown {...props} />);
    expect(screen.queryByTestId('stub-window-panel')).toBeNull();
    expect(screen.getByTestId('stub-region-panel').dataset.region).toBe('Northumberland');
  });
});

describe('MapDrilldown region level', () => {
  function regionProps(regionOver = {}) {
    const built = build();
    built.props.region = { ...built.props.region, row: REGION_ROW, ...regionOver };
    return built;
  }

  it('lists the region\'s own places and no other region\'s', () => {
    const { props } = regionProps();
    render(<MapDrilldown {...props} />);
    expect(screen.getByTestId('stub-region-panel').dataset.locations).toBe('Bamburgh');
  });

  it('passes a null gloss without an index or entry, and the entry when served', () => {
    const first = regionProps();
    const view = render(<MapDrilldown {...first.props} />);
    expect(screen.getByTestId('stub-region-panel').dataset.gloss).toBe('');
    view.unmount();
    const second = regionProps({
      glossIndex: new Map([['2026-12-05|SUNRISE|Northumberland', { headline: 'Clear horizon' }]]),
    });
    render(<MapDrilldown {...second.props} />);
    expect(screen.getByTestId('stub-region-panel').dataset.gloss).toBe('Clear horizon');
  });

  it('adds no slots and null picks for a reader without a shaped body', () => {
    const { props } = regionProps();
    render(<MapDrilldown {...props} />);
    expect(screen.getByTestId('stub-region-panel').dataset.picks).toBe('none');
    expect(screen.queryByTestId('wf-reg-panel-status-line')).toBeNull();
    expect(screen.queryByTestId('stub-all-door')).toBeNull();
  });

  it('adds no slots when the door facts are missing', () => {
    const { props } = regionProps({
      picks: new Map([['Northumberland', summary({ places: 3 })]]),
    });
    render(<MapDrilldown {...props} />);
    expect(screen.queryByTestId('wf-reg-panel-status-line')).toBeNull();
    expect(screen.queryByTestId('stub-all-door')).toBeNull();
  });

  it('draws the status line, the door and the change button for a region with no pick in it', () => {
    const { props } = regionProps({
      picks: new Map([['Northumberland', summary({ places: 3, subRegions: [{}, {}] })]]),
      doorFacts: { x: 'facts' },
    });
    render(<MapDrilldown {...props} />);
    expect(screen.getByTestId('wf-reg-panel-status-line')).toBeTruthy();
    expect(screen.getByTestId('wf-reg-panel-door-row')).toBeTruthy();
    const door = screen.getByTestId('stub-region-door');
    expect(door.dataset.places).toBe('3');
    expect(door.dataset.subs).toBe('2');
    expect(screen.getByTestId('wf-reg-panel-subregion-action')).toBeTruthy();
    expect(screen.queryByTestId('stub-all-door')).toBeNull();
  });

  it('draws the every-sub-region door under the actions for a region with picks', () => {
    const { props } = regionProps({
      picks: new Map([['Northumberland', summary({ places: 3, allowedPlaces: 2 })]]),
      doorFacts: { x: 'facts' },
    });
    render(<MapDrilldown {...props} />);
    expect(screen.getByTestId('stub-all-door').dataset.x).toBe('facts');
    expect(screen.queryByTestId('wf-reg-panel-status-line')).toBeNull();
    expect(screen.queryByTestId('wf-reg-panel-subregion-action')).toBeNull();
  });

  it('draws no slot for a region the roster has no place in, and passes empty picks', () => {
    const { props } = regionProps({ picks: new Map(), doorFacts: { x: 'facts' } });
    render(<MapDrilldown {...props} />);
    expect(screen.getByTestId('stub-region-panel').dataset.picks).toBe('0');
    expect(screen.queryByTestId('wf-reg-panel-status-line')).toBeNull();
    expect(screen.queryByTestId('stub-all-door')).toBeNull();
  });

  it('writes the return-to name, then clears the level, on back', () => {
    const { props, calls } = regionProps();
    render(<MapDrilldown {...props} />);
    fireEvent.click(screen.getByTestId('stub-region-back'));
    expect(calls).toEqual(['returnTo:Northumberland', 'region:null']);
  });

  it('closes through the passed close without touching the level', () => {
    const { props, calls } = regionProps();
    render(<MapDrilldown {...props} />);
    fireEvent.click(screen.getByTestId('stub-region-close'));
    expect(props.region.onClose).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
  });

  it('focuses the window pill, then jumps, on zoom', () => {
    const { props, calls } = regionProps();
    render(<MapDrilldown {...props} />);
    fireEvent.click(screen.getByTestId('stub-region-zoom'));
    expect(calls).toEqual(['focus', 'jump:Zoomed']);
  });

  it('survives a pill that is not mounted on zoom', () => {
    const { props, calls } = regionProps({ winPillRef: { current: null } });
    render(<MapDrilldown {...props} />);
    fireEvent.click(screen.getByTestId('stub-region-zoom'));
    expect(calls).toEqual(['jump:Zoomed']);
  });

  it('opens the sheet out of the plan with the region added to the spot', () => {
    const { props } = regionProps();
    render(<MapDrilldown {...props} />);
    fireEvent.click(screen.getByTestId('stub-region-sheet'));
    expect(props.region.onOpenLocationSheet).toHaveBeenCalledWith(false, { id: 7, regionName: 'Northumberland' });
  });
});

describe('MapDrilldown window level', () => {
  it('prints the unshaped note: ranking for a solar window, night for another kind', () => {
    const first = mount();
    const solar = screen.getByTestId('stub-window-panel').dataset.note;
    expect(solar.length).toBeGreaterThan(0);
    expect(screen.getByTestId('stub-window-panel').dataset.verdict).toBe('none');
    expect(screen.getByTestId('stub-window-panel').dataset.strong).toBe('');
    expect(first.props.window.onClose).not.toHaveBeenCalled();
  });

  it('prints the night note for a night window', () => {
    mount({ activeMapEvent: NIGHT });
    const night = screen.getByTestId('stub-window-panel').dataset.note;
    expect(night).not.toBe('');
    expect(night).toMatch(/night|astro|star/i);
  });

  it('gives the empty-scope window its own note, and a different window the ordinary one', () => {
    const base = build();
    const view = render(<MapDrilldown {...base.props} />);
    const ordinary = screen.getByTestId('stub-window-panel').dataset.note;
    view.unmount();
    const scoped = build();
    scoped.props.window = {
      ...scoped.props.window,
      reachVerdictSource: { windowKeys: new Set(['2026-12-05|SUNRISE']), tierMinutes: 60 },
    };
    render(<MapDrilldown {...scoped.props} />);
    const empty = screen.getByTestId('stub-window-panel').dataset.note;
    expect(empty).toMatch(/Nothing rated/);
    expect(empty).not.toBe(ordinary);
  });

  it('keeps the ordinary note when the tier names a different window', () => {
    const base = build();
    base.props.window = {
      ...base.props.window,
      reachVerdictSource: { windowKeys: new Set(['2026-12-06|SUNRISE']), tierMinutes: 60 },
    };
    render(<MapDrilldown {...base.props} />);
    expect(screen.getByTestId('stub-window-panel').dataset.note).not.toMatch(/Nothing rated/);
  });

  it('prints the shaped note and lead for a shaped solar body', () => {
    const { props } = build();
    props.window = {
      ...props.window,
      regionPicks: new Map(),
      rows: [
        { name: 'The Lake District', hasPicks: false, tier: 'GOOD', verdictLabel: 'Worth it' },
        { name: 'The Dales', hasPicks: true, tier: 'MAYBE', verdictLabel: 'Maybe' },
      ],
      verdicts: new Map([['ev1', { regionName: 'The Lake District' }]]),
    };
    render(<MapDrilldown {...props} />);
    const panel = screen.getByTestId('stub-window-panel');
    expect(panel.dataset.note).toMatch(/^Best in the Lake District, outside your sub-regions/);
    expect(panel.dataset.strong).toBe('Lake District');
    expect(panel.dataset.verdict).toBe('The Lake District');
  });

  it('prints the unshaped note for a shaped reader on a night window', () => {
    const { props } = build({ activeMapEvent: NIGHT });
    props.window = { ...props.window, regionPicks: new Map(), verdicts: new Map([['ev2', {}]]) };
    render(<MapDrilldown {...props} />);
    const panel = screen.getByTestId('stub-window-panel');
    expect(panel.dataset.strong).toBe('');
    expect(panel.dataset.verdict).toBe('yes');
  });

  it('forwards the scope flag and the return focus', () => {
    const { props } = build();
    props.window = { ...props.window, scopeIsArea: true, focusRegion: 'Cumbria' };
    render(<MapDrilldown {...props} />);
    expect(screen.getByTestId('stub-window-panel').dataset.scopeArea).toBe('true');
    expect(screen.getByTestId('stub-window-panel').dataset.focus).toBe('Cumbria');
  });

  it('stores the pressed row\'s name, not the row, and closes through the passed close', () => {
    const { props, calls } = mount();
    fireEvent.click(screen.getByTestId('stub-window-select'));
    expect(calls).toEqual(['region:Picked']);
    fireEvent.click(screen.getByTestId('stub-window-close'));
    expect(props.window.onClose).toHaveBeenCalledTimes(1);
  });
});
