import { createContext } from 'react';

/**
 * The box over the map where a layer whose chunk failed to load says so (`MapCanvasLayers`). `MapView` provides its own
 * element, outside Leaflet's container; null until it is mounted.
 *
 * @type {import('react').Context<?Element>}
 */
export const MapNoteHostContext = createContext(null);
