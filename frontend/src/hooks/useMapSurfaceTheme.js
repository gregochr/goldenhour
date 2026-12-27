import { createContext, useContext } from 'react';
import { useTheme } from './useTheme.js';

/**
 * The theme the MAP SURFACE paints in (Fell F4b, aurora "lit" addendum A: the map night island). `MapView` provides it
 * around the Leaflet map as `isAuroraMode ? 'dark' : theme`: while an aurora window is on screen the basemap and every
 * painter inside the map (heat field, labels, viewlines, topic rings) take the dark palette even on a light page.
 * `null` outside a provider, which reads as the page theme.
 */
export const MapSurfaceThemeContext = createContext(null);

/**
 * The theme a painter INSIDE the map draws with: the surface theme when `MapView` provides one, the page theme otherwise
 * (a layer rendered on its own, a test). Chrome around the map (toolbar, legend, panels, peek sheet) keeps `useTheme()`.
 *
 * @returns {'dark'|'light'} the theme
 */
export function useMapSurfaceTheme() {
  const pageTheme = useTheme();
  const surfaceTheme = useContext(MapSurfaceThemeContext);
  return surfaceTheme ?? pageTheme;
}
