/**
 * Records the props `MapView` hands each of its own children (not a test file). Every child below is wrapped, so it
 * draws as it always did and leaves its latest props in {@link childProps}. Import this file before `MapView`; it
 * takes `mapViewMocks.jsx` with it.
 */
import { vi } from 'vitest';
import { mapViewState } from './mapViewMocks.jsx';

const probe = vi.hoisted(() => {
  const seen = new Map();
  const wrap = (keyOf) => async (importOriginal) => {
    const real = await importOriginal();
    const { createElement } = await import('react');
    const Real = real.default;
    return {
      ...real,
      default: (props) => {
        seen.set(keyOf(props), props);
        return createElement(Real, props);
      },
    };
  };
  return { seen, wrap };
});

vi.mock('../components/map/MapCanvasLayers.jsx', probe.wrap(() => 'canvas'));
vi.mock('../components/map/MapStatusAndDoors.jsx', probe.wrap(() => 'status'));
vi.mock('../components/map/MapEmptyPills.jsx', probe.wrap(() => 'emptyPills'));
vi.mock('../components/map/MapTopLeftChrome.jsx', probe.wrap(() => 'topLeft'));
vi.mock('../components/map/MapToolbar.jsx', probe.wrap(() => 'toolbar'));
vi.mock('../components/map/MapDrilldown.jsx', probe.wrap(() => 'drilldown'));
vi.mock('../components/map/MapPhonePeek.jsx', probe.wrap(() => 'phonePeek'));
// The toolbar mounts its own chip row; only the phone's column is `MapView`'s direct child.
vi.mock('../components/map/MapTopicChips.jsx', probe.wrap((p) => (p.layout === 'column' ? 'topicColumn' : 'topicRow')));
vi.mock('../components/map/MapBottomLeftChrome.jsx', probe.wrap(() => 'bottomLeft'));
vi.mock('../components/map/MapScoredToast.jsx', probe.wrap(() => 'toast'));
vi.mock('../components/map/MapLegendCounts.jsx', probe.wrap(() => 'legendCounts'));
vi.mock('../components/map/MapLensLine.jsx', probe.wrap(() => 'lensLine'));

/** The latest props of each wrapped child, by short name, plus `container` for the Leaflet container's own. */
export function childProps() {
  return new Map([...probe.seen, ['container', mapViewState.containerProps]]);
}

/** Forgets what was recorded, so a child that is no longer drawn drops out of {@link childProps}. */
export function forgetChildProps() {
  probe.seen.clear();
  mapViewState.containerProps = undefined;
}

/** The sort order of every list here: by code unit, as a bare `sort()` orders them (a list compares as its text). */
export function byCodeUnit(left, right) {
  const a = String(left);
  const b = String(right);
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

const isPlain = (v) => v != null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
/** A ref object is a leaf: its identity is what matters, not what it holds at this moment. */
const isRef = (v) => isPlain(v) && Object.keys(v).join() === 'current';
/** An element is a leaf: the one element `MapView` passes is the toolbar, which is recorded as a child of its own. */
const isElement = (v) => isPlain(v) && typeof v.$$typeof === 'symbol';

/**
 * A child's props as paths, read across two renders: a plain object or an element that is NOT the one the render
 * before passed was built at render, so it is walked into; one that is the same object is a value, and a leaf.
 * Inline groups (`legend`, `card`, `toolbar.tide.upsell` …) are therefore listed prop by prop, and data is not.
 *
 * @param {object} before the child's props on one render
 * @param {object} after the same child's props on the next
 * @returns {{names: string[], renewed: string[], unset: string[], nulls: string[]}} every path; those whose object or
 *          function is new; those holding {@code undefined}; those holding {@code null}
 */
export function propShape(before, after) {
  const names = [];
  const renewed = [];
  const unset = [];
  const nulls = [];
  const walk = (was, is, prefix) => {
    Object.keys(is).filter((key) => key !== 'children').forEach((key) => {
      const value = is[key];
      const previous = was?.[key];
      const path = `${prefix}${key}`;
      const isNew = (typeof value === 'function' || (value !== null && typeof value === 'object'))
        && !Object.is(previous, value);
      if (isNew && isPlain(value) && !isRef(value) && !isElement(value) && Object.keys(value).length > 0) {
        walk(previous, value, `${path}.`);
        return;
      }
      names.push(path);
      if (isNew) renewed.push(path);
      if (value === undefined) unset.push(path);
      if (value === null) nulls.push(path);
    });
  };
  walk(before, after, '');
  return {
    names: names.sort(byCodeUnit),
    renewed: renewed.sort(byCodeUnit),
    unset: unset.sort(byCodeUnit),
    nulls: nulls.sort(byCodeUnit),
  };
}

/**
 * Which paths hold the very same function, ref, list or index on one render: the wiring between `MapView` and its
 * children, which a swapped or dropped name changes. Plain objects are groups of props, not values, so they are walked.
 *
 * @param {Map<string, object>} children {@link childProps}
 * @returns {string[][]} each set of two or more paths (as `child:path`) that share one value
 */
export function sharedValues(children) {
  const holders = new Map();
  const walk = (value, path, depth) => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return;
    if (isElement(value)) return;
    if (isPlain(value) && !isRef(value)) {
      if (depth < 3) Object.keys(value).forEach((key) => walk(value[key], `${path}.${key}`, depth + 1));
      return;
    }
    holders.set(value, [...(holders.get(value) ?? []), path]);
  };
  children.forEach((props, child) => {
    if (props) Object.keys(props).filter((k) => k !== 'children').forEach((k) => walk(props[k], `${child}:${k}`, 0));
  });
  return [...holders.values()].filter((paths) => paths.length > 1).map((paths) => paths.sort(byCodeUnit)).sort(byCodeUnit);
}
