/**
 * Everything a `MapView` render can be read by, as `{path: text}` (not a test file): each recorded child's props, walked
 * down, and the page's HTML. Two renders that differ anywhere a child or a reader could tell differ here.
 */
import { byCodeUnit, childProps } from './mapViewChildProbes.jsx';

const isPlain = (v) => v != null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

/** One value as flat `[path, text]` pairs. A ref is a leaf, an element is skipped, a cycle and a great depth stop. */
function walk(value, path, out, depth, seen) {
  if (value === null || value === undefined || typeof value !== 'object') {
    out[path] = typeof value === 'function' ? 'function' : `${typeof value}:${String(value)}`;
    return;
  }
  if (typeof value.$$typeof === 'symbol') return;
  if (isPlain(value) && Object.keys(value).join() === 'current') {
    out[path] = 'ref';
    return;
  }
  if (seen.has(value) || depth > 6) {
    out[path] = 'deeper';
    return;
  }
  seen.add(value);
  if (value instanceof Map || value instanceof Set) {
    out[path] = `${value.constructor.name}:${value.size}`;
    [...value].forEach((entry, i) => walk(entry, `${path}.${i}`, out, depth + 1, seen));
  } else if (value instanceof Date) {
    out[path] = value.toISOString();
  } else if (value instanceof Element) {
    out[path] = 'node';
  } else {
    if (Array.isArray(value)) out[path] = `array:${value.length}`;
    Object.keys(value).filter((key) => key !== 'children')
      .forEach((key) => walk(value[key], `${path}.${key}`, out, depth + 1, seen));
  }
  seen.delete(value);
}

/** React's `useId` counts on from render to render, so two equal views differ in nothing but it. */
const sameIds = (text) => text.replace(/«r[0-9a-z]+»|:r[0-9a-z]+:|_r_[0-9a-z]+_/g, 'id');

/** The children's props as they stand, plus the page. */
export function fingerprint() {
  const out = { html: document.body.innerHTML };
  childProps().forEach((props, child) => {
    if (props) walk(props, child, out, 0, new Set());
  });
  return Object.fromEntries(Object.entries(out).map(([path, text]) => [path, sameIds(text)]));
}

/** The paths at which two {@link fingerprint}s differ, sorted. */
export function differences(one, other) {
  return [...new Set([...Object.keys(one), ...Object.keys(other)])]
    .filter((path) => one[path] !== other[path])
    .sort(byCodeUnit);
}
