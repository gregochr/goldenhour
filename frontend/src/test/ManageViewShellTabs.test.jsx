import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import './manageViewMocks.js';
import {
  GROUPS, TABS, activeProbeTab, expectChosen, follow, loadAt, log, pane, pressTab, resetWorld, seen, setWidth, settle,
} from './manageViewStubs.jsx';
import ManageView from '../components/ManageView.jsx';
import useOperationsRoute from '../hooks/useOperationsRoute.js';

const LAYOUTS = ['phone', 'tablet', 'wide'];
const CARD = 'card';
const BARE_CARD = 'card phone:rounded-none phone:border-0 phone:bg-transparent phone:p-0';
const HEADED = 'card flex flex-col gap-4';

/** The pane's markup around each tab's view: a card, a headed card or none. */
const PANE_MARKUP = {
  users: [CARD], locations: [CARD], regions: [CARD], areas: [CARD], seasons: [CARD], tides: [BARE_CARD], waitlist: [BARE_CARD],
  runs: [CARD], scheduler: [CARD], traveldays: [CARD], models: [null], skyeval: [null],
  hottopics: [HEADED, 'Hot topic simulation'], warnings: [HEADED, 'Met Office weather warnings'],
  rewind: [HEADED, 'Rewind'],
};

/** The props each view is given, by name. */
const PANE_PROPS = {
  locations: ['onAttentionCountChange', 'onLocationsChanged'],
  waitlist: ['onCountChange'],
  runs: ['activeRunId', 'onActiveRunChange', 'onActiveRunClear', 'onLiveCountChange'],
};

function expectedPane(tab) {
  const [card, heading] = PANE_MARKUP[tab];
  const view = `<div data-testid="probe" data-tab="${tab}">none</div>`;
  if (!card) return view;
  const title = heading ? `<p class="text-sm font-semibold text-ink">${heading}</p>` : '';
  return `<div class="${card}">${title}${view}</div>`;
}

function mount(props = {}) {
  return render(<ManageView onComplete={props.onComplete ?? vi.fn()} />);
}

beforeEach(() => resetWorld());
afterEach(() => vi.unstubAllGlobals());

describe.each(LAYOUTS)('ManageView shell on %s: every tab', (layout) => {
  beforeEach(() => resetWorld(layout));

  it.each(TABS)('by address: #manage/$tab draws its pane, markup and props', async ({ group, tab }) => {
    loadAt(`#manage/${tab}`);
    mount();
    await settle();

    expectChosen(layout, group, tab);
    expect(pane().className).toBe('min-w-0 flex-1 animate-popup-refresh w-full');
    expect(pane().innerHTML).toBe(expectedPane(tab));
    expect(Object.keys(seen[tab].props).sort()).toEqual(PANE_PROPS[tab] ?? []);
    expect(window.location.hash).toBe(`#manage/${tab}`);
  });

  it.each(TABS)('by press: $tab writes #manage/$tab and draws it', async ({ group, tab }) => {
    mount();
    pressTab(layout, tab);
    await settle();

    expect(window.location.hash).toBe(`#manage/${tab}`);
    expectChosen(layout, group, tab);
    expect(activeProbeTab()).toBe(tab);
  });

  it('gives the outer box the layout class', () => {
    const { container } = mount();
    expect(container.firstChild.className).toBe(layout === 'wide' ? 'flex items-start gap-6' : 'flex flex-col gap-4');
    expect(container.firstChild.children).toHaveLength(layout === 'tablet' ? 3 : 2);
    expect(container.firstChild.lastChild).toBe(pane());
  });

  it('replaces the pane on every tab change, including between two card tabs', async () => {
    loadAt('#manage/users');
    mount();
    let wrapper = pane();
    let card = wrapper.firstChild;
    for (const tab of ['waitlist', 'locations', 'regions', 'runs', 'models', 'skyeval', 'rewind', 'warnings']) {
      follow(`#manage/${tab}`);
      expect(pane()).not.toBe(wrapper);
      expect(pane().firstChild).not.toBe(card);
      wrapper = pane();
      card = wrapper.firstChild;
    }
    await settle();
  });

  it('keeps the pane when the tab it is on is pressed again', async () => {
    loadAt('#manage/regions');
    mount();
    const wrapper = pane();
    const view = screen.getByTestId('probe');
    if (layout === 'phone') pressTab(layout, 'regions');
    else fireEvent.click(screen.getByTestId('manage-tab-regions'));
    expect(pane()).toBe(wrapper);
    expect(screen.getByTestId('probe')).toBe(view);
    await settle();
  });
});

describe('ManageView shell: the tablet bar', () => {
  it('a group press goes to its first tab, even when the group already stands', async () => {
    loadAt('#manage/tides');
    mount();
    fireEvent.click(screen.getByTestId('manage-group-places'));
    await settle();

    expect(window.location.hash).toBe('#manage/locations');
    expect(activeProbeTab()).toBe('locations');
  });

  it('draws the bar buttons with their exact markup, chosen and not', async () => {
    mount();
    await settle();
    expect(screen.getByTestId('manage-group-runs').outerHTML).toBe(
      '<button class="pb-2 text-sm font-semibold transition-colors border-b-2 text-on border-on" data-testid="manage-group-runs">Runs</button>',
    );
    expect(screen.getByTestId('manage-group-places').outerHTML).toBe(
      '<button class="pb-2 text-sm font-semibold transition-colors border-b-2 text-ink-2 hover:text-ink border-transparent" data-testid="manage-group-places">Places</button>',
    );
    expect(screen.getByTestId('manage-tab-runs').outerHTML).toBe(
      '<button class="pb-1.5 text-xs font-medium transition-colors border-b-2 text-ink border-ink-2" data-testid="manage-tab-runs">Runs</button>',
    );
    expect(screen.getByTestId('manage-tab-models').outerHTML).toBe(
      '<button class="pb-1.5 text-xs font-medium transition-colors border-b-2 text-ink-3 hover:text-ink-2 border-transparent" data-testid="manage-tab-models">Model Config</button>',
    );
    expect(screen.getByTestId('manage-group-bar').className).toBe('flex flex-wrap gap-x-6 gap-y-2 border-b border-line');
    expect(screen.getByTestId('manage-tab-bar').className).toBe('flex flex-wrap gap-x-5 gap-y-2');
  });

  it('keeps a pressed group button, and its focus, across the change', async () => {
    const user = userEvent.setup();
    mount();
    const button = screen.getByTestId('manage-group-people');
    await user.click(button);
    expect(screen.getByTestId('manage-group-people')).toBe(button);
    expect(button).toHaveFocus();
  });
});

describe('ManageView shell: the sidebar', () => {
  beforeEach(() => resetWorld('wide'));

  it('draws the tab buttons with their exact markup, chosen and not', async () => {
    mount();
    await settle();
    expect(screen.getByTestId('manage-tab-runs').outerHTML).toBe(
      '<button aria-current="page" class="flex items-center text-left px-2 py-1 text-sm rounded transition-colors border-l-2 text-on border-on bg-on/10 font-medium" data-testid="manage-tab-runs">Runs</button>',
    );
    expect(screen.getByTestId('manage-tab-models').outerHTML).toBe(
      '<button class="flex items-center text-left px-2 py-1 text-sm rounded transition-colors border-l-2 text-ink-2 hover:text-ink border-transparent" data-testid="manage-tab-models">Model Config</button>',
    );
    const places = screen.getByTestId('manage-sidebar-group-places');
    expect(places.getAttribute('role')).toBe('group');
    expect(places.getAttribute('aria-labelledby')).toBe('manage-sidebar-heading-places');
    expect(places.firstChild.outerHTML).toBe(
      '<p id="manage-sidebar-heading-places" class="text-kicker font-semibold text-ink-3 px-2">Places</p>',
    );
    expect(screen.getByTestId('manage-sidebar').className).toBe('w-44 shrink-0 flex flex-col gap-4');
  });
});

describe('ManageView shell: the keyboard', () => {
  it.each(['tablet', 'wide'])('on %s Enter and Space choose a focused tab, and focus stays on it', async (layout) => {
    resetWorld(layout);
    const user = userEvent.setup();
    mount();
    if (layout === 'tablet') {
      screen.getByTestId('manage-group-places').focus();
      await user.keyboard('{Enter}');
      expect(window.location.hash).toBe('#manage/locations');
      expect(screen.getByTestId('manage-group-places')).toHaveFocus();
    }
    for (const [tab, key] of [['regions', '{Enter}'], ['areas', ' ']]) {
      screen.getByTestId(`manage-tab-${tab}`).focus();
      await user.keyboard(key);
      expect(window.location.hash).toBe(`#manage/${tab}`);
      expect(screen.getByTestId(`manage-tab-${tab}`)).toHaveFocus();
    }
  });

  it('Tab moves through the sidebar in the groups\' order', async () => {
    resetWorld('wide');
    const user = userEvent.setup();
    mount();
    const order = [];
    for (let i = 0; i < TABS.length; i += 1) {
      await user.tab();
      order.push(document.activeElement.dataset.testid);
    }
    expect(order).toEqual(TABS.map(({ tab }) => `manage-tab-${tab}`));
  });
});

describe('ManageView shell: the phone menu', () => {
  beforeEach(() => resetWorld('phone'));

  it('is a native select that every group is a part of, with the exact markup', async () => {
    mount();
    await settle();
    const select = screen.getByTestId('manage-section-select');
    expect(select.id).toBe('manage-section-select');
    expect(select.className).toBe('field phone:min-h-11');
    expect(select.previousElementSibling.outerHTML).toBe('<label for="manage-section-select" class="sr-only">Section</label>');
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual(GROUPS.flatMap((g) => g.tabs));
  });

  it('keeps focus and its node when a choice is made', async () => {
    const user = userEvent.setup();
    mount();
    const select = screen.getByTestId('manage-section-select');
    await user.selectOptions(select, 'areas');
    expect(screen.getByTestId('manage-section-select')).toBe(select);
    expect(select).toHaveFocus();
    expect(activeProbeTab()).toBe('areas');
  });

  it('does nothing on Escape or a press outside: the browser owns the menu', async () => {
    loadAt('#manage/regions');
    mount();
    const select = screen.getByTestId('manage-section-select');
    select.focus();
    fireEvent.keyDown(select, { key: 'Escape' });
    expect(select).toHaveFocus();
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    await settle();
    expect(window.location.hash).toBe('#manage/regions');
    expect(select).toHaveValue('regions');
    expect(activeProbeTab()).toBe('regions');
  });
});

describe('ManageView shell: addresses', () => {
  it.each([
    ['', ''],
    ['#manage', '#manage'],
    ['#manage/', '#manage/'],
    ['#manage//regions', '#manage//regions'],
    ['#manage/nonsense', '#manage/nonsense'],
    ['#manage/Regions', '#manage/Regions'],
    ['#manageregions', '#manageregions'],
    ['#/manage/regions', '#/manage/regions'],
    ['#invite=abc', '#invite=abc'],
    ['#manage?range=1', '#manage?range=1'],
  ])('%j opens on Runs and leaves the address as %j', async (given, left) => {
    loadAt(given || '/');
    mount();
    await settle();
    expect(activeProbeTab()).toBe('runs');
    expect(window.location.hash).toBe(left);
  });

  it.each([
    ['#manage/regions/abc', 'regions'],
    ['#manage/regions?region=3', 'regions'],
    ['#manage/regions/', 'regions'],
  ])('%j opens %s and stays', async (given, tab) => {
    loadAt(given);
    mount();
    await settle();
    expect(activeProbeTab()).toBe(tab);
    expect(window.location.hash).toBe(given);
  });

  it.each([
    ['#manage/metrics', '#manage/runs'],
    ['#manage/metrics/job/5?kind=tide', '#manage/runs/job/5?kind=tide'],
    ['#manage/pipelineruns', '#manage/runs'],
    ['#manage/pipelineruns/412', '#manage/runs/cycle/412'],
    ['#manage/pipelineruns/abc', '#manage/runs'],
    ['#manage/pipelineruns/412/', '#manage/runs/cycle/412'],
    ['#manage/pipelineruns/412?kind=cycles', '#manage/runs/cycle/412?kind=cycles'],
  ])('the old %j becomes %j on first load, with the entry, its state and no new entry', async (given, to) => {
    window.history.replaceState({ layer: 7 }, '', given);
    const length = window.history.length;
    mount();
    await settle();
    expect(window.location.hash).toBe(to);
    expect(window.history.state).toEqual({ layer: 7 });
    expect(window.history.length).toBe(length);
  });

  it('rewrites an old address on every render, not only the first, and leaves the tab alone', async () => {
    loadAt('#manage/regions');
    const onComplete = vi.fn();
    const { rerender } = render(<ManageView onComplete={onComplete} />);
    await settle();
    loadAt('#manage/metrics');
    expect(window.location.hash).toBe('#manage/metrics');

    rerender(<ManageView onComplete={onComplete} />);

    expect(window.location.hash).toBe('#manage/runs');
    expect(activeProbeTab()).toBe('regions');
  });

  it('reads the first tab once: a later address with no event moves nothing', async () => {
    loadAt('#manage/regions');
    const onComplete = vi.fn();
    const { rerender } = render(<ManageView onComplete={onComplete} />);
    await settle();
    loadAt('#manage/users');
    rerender(<ManageView onComplete={onComplete} />);
    expect(activeProbeTab()).toBe('regions');
  });

  it('tells a mounted Runs view about the address once it has rewritten an old one', async () => {
    loadAt('#manage/runs');
    mount();
    await settle();
    const events = [];
    const note = () => events.push(window.location.hash);
    window.addEventListener('hashchange', note);
    follow('#manage/pipelineruns/77');
    window.removeEventListener('hashchange', note);
    // follow() sends one event and the shell sends a second, both reading the rewritten address.
    expect(events).toEqual(['#manage/runs/cycle/77', '#manage/runs/cycle/77']);
    expect(screen.getByTestId('probe')).toHaveTextContent('none');
  });
});

describe('ManageView shell: Back and Forward', () => {
  /** Traverses history and waits for the browser to have said so. */
  async function go(steps, hash) {
    act(() => { window.history.go(steps); });
    await waitFor(() => expect(window.location.hash).toBe(hash));
    await settle();
  }

  it.each(LAYOUTS)('on %s walks the tabs pressed, both ways', async (layout) => {
    resetWorld(layout);
    loadAt('#manage/runs');
    mount();
    pressTab(layout, 'regions');
    await settle();
    pressTab(layout, 'skyeval');
    await settle();

    await go(-1, '#manage/regions');
    expect(activeProbeTab()).toBe('regions');
    // The tablet bar pressed the group first, which wrote its own entry.
    if (layout === 'tablet') await go(-1, '#manage/locations');
    await go(layout === 'tablet' ? 2 : 1, '#manage/skyeval');
    expect(activeProbeTab()).toBe('skyeval');
  });

  it('returns to the selection the address held', async () => {
    resetWorld('wide');
    loadAt('#manage/runs');
    mount();
    follow('#manage/tides/12');
    await settle();
    pressTab('wide', 'regions');
    await settle();

    await go(-1, '#manage/tides/12');
    expect(activeProbeTab()).toBe('tides');
    expect(screen.getByTestId('probe')).toHaveTextContent('12');
  });

  it('keeps the tab when Back reaches an entry that is not an Operations tab', async () => {
    resetWorld('wide');
    loadAt('#elsewhere');
    window.history.pushState(null, '', '#manage/runs');
    mount();
    pressTab('wide', 'regions');
    await settle();
    await go(-2, '#elsewhere');
    expect(activeProbeTab()).toBe('regions');
  });

  it('goes out of Operations and back into the tab the address names', async () => {
    resetWorld('wide');
    function Shell() {
      const { isOpen, open } = useOperationsRoute({ allowed: true });
      return (
        <>
          <button type="button" onClick={() => open()}>open</button>
          {isOpen && <ManageView onComplete={vi.fn()} />}
        </>
      );
    }
    loadAt('/');
    render(<Shell />);
    fireEvent.click(screen.getByText('open'));
    await waitFor(() => expect(screen.getByTestId('manage-sidebar')).toBeInTheDocument());
    pressTab('wide', 'tides');
    await settle();

    await go(-1, '#manage/runs');
    expect(activeProbeTab()).toBe('runs');
    await go(-1, '');
    expect(screen.queryByTestId('manage-sidebar')).toBeNull();
    await go(2, '#manage/tides');
    await waitFor(() => expect(screen.getByTestId('manage-sidebar')).toBeInTheDocument());
    expect(activeProbeTab()).toBe('tides');
  });
});

describe('ManageView shell: crossing a layout width with a tab open', () => {
  const PAIRS = LAYOUTS.flatMap((from) => LAYOUTS.filter((to) => to !== from).map((to) => [from, to]));

  it.each(PAIRS)('%s to %s swaps the navigation and keeps the pane, its view and the focus in it', async (from, to) => {
    resetWorld(from);
    loadAt('#manage/tides/12');
    mount();
    await settle();
    const wrapper = pane();
    const view = screen.getByTestId('probe');
    view.tabIndex = -1;
    view.focus();
    log.length = 0;

    setWidth(to);

    expect(pane()).toBe(wrapper);
    expect(screen.getByTestId('probe')).toBe(view);
    expect(view).toHaveFocus();
    expect(log.filter((line) => !line.startsWith('media:'))).toEqual([]);
    expectChosen(to, 'places', 'tides');
    const navigations = ['manage-section-select', 'manage-group-bar', 'manage-sidebar']
      .filter((id) => screen.queryByTestId(id));
    expect(navigations).toHaveLength(1);
  });

  it('keeps the run being followed and the tab chosen after the widths change', async () => {
    resetWorld('wide');
    mount();
    await settle();
    act(() => seen.runs.props.onActiveRunChange(41));
    setWidth('phone');
    setWidth('tablet');
    expect(seen.runs.props.activeRunId).toBe(41);
    expect(window.location.hash).toBe('');
  });
});

describe('ManageView shell: what the views are given', () => {
  it('passes onComplete on to Locations, and keeps each callback the same across renders and tabs', async () => {
    resetWorld('wide');
    const onComplete = vi.fn();
    const { rerender } = render(<ManageView onComplete={onComplete} />);
    await settle();
    for (const tab of ['locations', 'waitlist', 'runs', 'locations', 'waitlist', 'runs']) {
      pressTab('wide', tab);
      rerender(<ManageView onComplete={onComplete} />);
    }
    act(() => seen.runs.props.onActiveRunChange(9));
    await settle();

    expect(seen.locations.values.onLocationsChanged.size).toBe(1);
    act(() => seen.locations.props.onLocationsChanged());
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(seen.locations.values.onAttentionCountChange.size).toBe(1);
    expect(seen.waitlist.values.onCountChange.size).toBe(1);
    expect(seen.runs.values.onLiveCountChange.size).toBe(1);
    expect(seen.runs.values.onActiveRunChange.size).toBe(1);
    expect(seen.runs.values.onActiveRunClear.size).toBe(1);
  });

  it('holds the followed run across tabs, and clears it on request', async () => {
    resetWorld('wide');
    mount();
    await settle();
    expect(seen.runs.props.activeRunId).toBeNull();
    act(() => seen.runs.props.onActiveRunChange(41));
    expect(seen.runs.props.activeRunId).toBe(41);
    pressTab('wide', 'regions');
    pressTab('wide', 'runs');
    expect(seen.runs.props.activeRunId).toBe(41);
    act(() => seen.runs.props.onActiveRunClear());
    expect(seen.runs.props.activeRunId).toBeNull();
  });
});
