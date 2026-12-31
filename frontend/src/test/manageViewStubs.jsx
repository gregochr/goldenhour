import { useEffect } from 'react';
import { vi, expect } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import useHashSelection from '../hooks/useHashSelection.js';

/** The Operations tabs as the reader meets them, written out rather than imported from the view. */
const TABLE = `
  runs Runs         | runs=Runs, models=Model Config, scheduler=Scheduler, traveldays=Travel Days
  places Places     | locations=Locations, regions=Regions, areas=Areas, seasons=Seasons, tides=Tides
  people People     | users=Users, waitlist=Waitlist
  testing Testing   | skyeval=Sky Eval, hottopics=Hot Topics, warnings=Warnings, rewind=Rewind
`;

export const GROUPS = TABLE.trim().split('\n').map((line) => {
  const [head, list] = line.split('|');
  const [group, label] = head.trim().split(' ');
  return { group, label, tabs: list.split(',').map((pair) => pair.trim().split('=')) };
});

export const TABS = GROUPS.flatMap(({ group, tabs }) => tabs.map(([tab, label]) => ({ group, tab, label })));

export const LAYOUT_WIDTHS = { phone: 390, tablet: 800, wide: 1440 };

/** The three network reads the shell makes; the test files set their answers. */
export const api = {
  fetchRuns: vi.fn(),
  getWaitlist: vi.fn(),
  fetchLocations: vi.fn(),
};

/** What happened, in order: mounts, unmounts and whatever a test pushes. */
export const log = [];

/** The props each probe was last rendered with, and every distinct value each prop has had. */
export const seen = {};

/** A stand-in for one Operations view: it says which tab it is, what it was given and what the hash selects. */
export function probe(tab) {
  function Probe(props) {
    const { selectedId } = useHashSelection(tab);
    useEffect(() => {
      log.push(`mount:${tab}`);
      return () => log.push(`unmount:${tab}`);
    }, []);
    const record = seen[tab] ?? (seen[tab] = { values: {} });
    record.props = props;
    Object.entries(props).forEach(([name, value]) => {
      record.values[name] = record.values[name] ?? new Set();
      record.values[name].add(value);
    });
    return (
      <div data-testid="probe" data-tab={tab}>
        {selectedId ?? 'none'}
      </div>
    );
  }
  return { default: Probe };
}

const listeners = new Map();
let width = LAYOUT_WIDTHS.tablet;

function matches(query) {
  const max = /max-width: (\d+)px/.exec(query);
  if (max) return width <= Number(max[1]);
  const min = /min-width: (\d+)px/.exec(query);
  return min ? width >= Number(min[1]) : false;
}

/** A media-query list that follows {@link setWidth}. */
export function installMedia(layout = 'tablet') {
  width = LAYOUT_WIDTHS[layout];
  listeners.clear();
  vi.stubGlobal('matchMedia', (query) => ({
    media: query,
    get matches() { return matches(query); },
    addEventListener(_type, fn) {
      log.push(`media:${query}`);
      if (!listeners.has(query)) listeners.set(query, new Set());
      listeners.get(query).add(fn);
    },
    removeEventListener(_type, fn) { listeners.get(query)?.delete(fn); },
  }));
}

/** Crosses to another width, firing the media queries' listeners as a browser does. */
export function setWidth(layout) {
  width = LAYOUT_WIDTHS[layout];
  act(() => {
    listeners.forEach((fns, query) => fns.forEach((fn) => fn({ matches: matches(query) })));
  });
}

/** A clean address, clean logs and quiet answers. */
export function resetWorld(layout = 'tablet') {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
  log.length = 0;
  Object.keys(seen).forEach((key) => delete seen[key]);
  installMedia(layout);
  api.fetchRuns.mockResolvedValue({ runningCount: 0 });
  api.getWaitlist.mockResolvedValue([]);
  api.fetchLocations.mockResolvedValue([]);
}

/** Sets the address without an event, as though the page had been loaded on it. */
export function loadAt(hash) {
  window.history.replaceState(window.history.state, '', hash);
}

/** A link elsewhere in Operations: the hash moves and the browser tells the listeners. */
export function follow(hash) {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

/** Lets every settled promise and its state write through. */
export function settle() {
  return act(async () => {});
}

/** A request that answers when the test says so. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** The pane that holds the active tab's view: the sibling after the navigation. */
export function pane() {
  return document.querySelector('.animate-popup-refresh');
}

export function activeProbeTab() {
  return screen.getByTestId('probe').dataset.tab;
}

/** Presses a tab the way the layout offers it. */
export function pressTab(layout, tab) {
  if (layout === 'phone') {
    fireEvent.change(screen.getByTestId('manage-section-select'), { target: { value: tab } });
    return;
  }
  if (layout === 'tablet') {
    const { group } = TABS.find((t) => t.tab === tab);
    fireEvent.click(screen.getByTestId(`manage-group-${group}`));
  }
  fireEvent.click(screen.getByTestId(`manage-tab-${tab}`));
}

/** Which tab the navigation on screen says is chosen. */
export function expectChosen(layout, group, tab) {
  if (layout === 'phone') {
    expect(screen.getByTestId('manage-section-select')).toHaveValue(tab);
  } else if (layout === 'wide') {
    expect(screen.getByTestId(`manage-tab-${tab}`)).toHaveAttribute('aria-current', 'page');
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
  } else {
    expect(screen.getByTestId(`manage-group-${group}`)).toHaveClass('border-on');
    expect(screen.getByTestId(`manage-tab-${tab}`)).toHaveClass('text-ink', 'border-ink-2');
  }
}
