/**
 * The appearance store (Fell F4a): the reader's Dark / Light / Follow-system choice, the resolved theme, and the one
 * place that writes `<html data-theme>` and the `theme-color` meta. The choice is per device (owner decision D5): it
 * lives in `localStorage`, never in the API or the database, and logout keeps it.
 *
 * <p>The store is the single source of truth. The inline boot script in `index.html` only paints before React; if it is blocked the
 * store still ends right once the bundle runs, because it writes both on start and on every change (a preference
 * change, the system setting changing under Follow system, another tab's `storage` event).
 */

import { readMapFilter, writeMapFilter } from './mapFilterStorage.js';
import { THEME_COLOR_META } from './palette.js';

/** The localStorage key (the device's, so logout leaves it). */
export const APPEARANCE_KEY = 'photocast.appearance';
/** The three preferences, in the order the Appearance setting lists them. */
export const PREFERENCES = Object.freeze(['system', 'dark', 'light']);
/** The media query that says the system is light. */
export const LIGHT_QUERY = '(prefers-color-scheme: light)';

/**
 * The theme a preference resolves to. Light only for an explicit light, or Follow system on a light system;
 * everything else is dark, so a browser that reports nothing (jsdom's `matches: false`) stays dark.
 *
 * @param {string} preference 'system' | 'dark' | 'light' (anything else reads as 'system')
 * @param {boolean} systemLight whether the system asks for a light scheme
 * @returns {'dark'|'light'} the resolved theme
 */
export function resolveTheme(preference, systemLight) {
  if (preference === 'light') return 'light';
  if (preference === 'dark') return 'dark';
  return systemLight ? 'light' : 'dark';
}

/** The stored preference, or 'system' when nothing valid is stored or storage is denied. */
function readPreference() {
  const stored = readMapFilter(APPEARANCE_KEY);
  return PREFERENCES.includes(stored) ? stored : 'system';
}

const listeners = new Set();
let state = null;
let media = null;
let mediaAttached = false;

/** The system media query list, or null where there is no `matchMedia`. */
function mediaList() {
  if (media) return media;
  media = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(LIGHT_QUERY) : null;
  return media;
}

/** Whether the system asks for light RIGHT NOW (a live read: a stored copy goes stale while an explicit choice holds no listener). */
function systemIsLight() {
  const list = mediaList();
  return list ? list.matches : false;
}

/** Writes `data-theme` and the theme-color meta for {@code theme}. */
function applyToDocument(theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR_META[theme]);
}

/** Recomputes the resolved theme from the state, writes the document, and tells subscribers if it changed. */
function commit(next) {
  const theme = resolveTheme(next.preference, next.systemLight);
  const changed = !state || state.theme !== theme || state.preference !== next.preference;
  state = { preference: next.preference, systemLight: next.systemLight, theme };
  applyToDocument(theme);
  if (changed) listeners.forEach((l) => l());
}

/** The media listener: the system setting changed. Only attached under Follow system. */
function onMediaChange(event) {
  commit({ preference: state.preference, systemLight: event.matches });
}

/** Attaches the media listener under Follow system and detaches it under an explicit choice. */
function syncMediaListener() {
  const list = mediaList();
  if (!list) return;
  const wanted = state.preference === 'system';
  if (wanted && !mediaAttached) {
    list.addEventListener('change', onMediaChange);
    mediaAttached = true;
  } else if (!wanted && mediaAttached) {
    list.removeEventListener('change', onMediaChange);
    mediaAttached = false;
  }
}

/** Another tab changed the stored preference. */
function onStorage(event) {
  if (event.key !== null && event.key !== APPEARANCE_KEY) return;
  commit({ preference: readPreference(), systemLight: systemIsLight() });
  syncMediaListener();
}

/**
 * Starts the store (idempotent): reads the stored preference and the system setting, writes `data-theme` and the
 * meta, and attaches the `storage` listener. Called once from `main.jsx` and lazily by the first read.
 */
export function initAppearance() {
  if (state) return;
  commit({ preference: readPreference(), systemLight: systemIsLight() });
  syncMediaListener();
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
}

/** @returns {'system'|'dark'|'light'} the stored preference */
export function getPreference() {
  initAppearance();
  return state.preference;
}

/** @returns {'dark'|'light'} the resolved theme (a string, so it is a stable snapshot for `useSyncExternalStore`) */
export function getTheme() {
  initAppearance();
  return state.theme;
}

/**
 * Subscribes to theme and preference changes.
 *
 * @param {Function} listener called after every change
 * @returns {Function} the unsubscribe
 */
export function subscribeAppearance(listener) {
  initAppearance();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Sets the preference: stores it (fail-soft; a denied storage still holds it for this session), resolves, and
 * repaints. An unknown value is ignored.
 *
 * @param {string} preference 'system' | 'dark' | 'light'
 */
export function setAppearance(preference) {
  if (!PREFERENCES.includes(preference)) return;
  initAppearance();
  writeMapFilter(APPEARANCE_KEY, preference);
  commit({ preference, systemLight: systemIsLight() });
  syncMediaListener();
}

/** Test seam: forgets the store and detaches every listener so the next read starts from storage and the media query. */
export function resetAppearanceForTests() {
  if (mediaAttached && media) media.removeEventListener('change', onMediaChange);
  if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  listeners.clear();
  state = null;
  media = null;
  mediaAttached = false;
}
