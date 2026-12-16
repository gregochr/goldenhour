import { useSyncExternalStore } from 'react';
import { getTheme, subscribeAppearance } from '../utils/appearance.js';

/** What a server render (there is none) or a store-less environment sees. */
const SERVER_THEME = 'dark';

/**
 * The resolved theme, 'dark' or 'light' (Fell F4a). Every paint site (a canvas, a Leaflet layer, a style built in JS)
 * calls this and puts `paletteFor(theme)` / `rampFor(theme)` in its effect or memo deps, so a theme change repaints it
 * with no prop chain. Until F4b the theme is locked to dark (`appearance.js`, `THEME_LOCK`).
 *
 * @returns {'dark'|'light'} the resolved theme
 */
export function useTheme() {
  return useSyncExternalStore(subscribeAppearance, getTheme, () => SERVER_THEME);
}
