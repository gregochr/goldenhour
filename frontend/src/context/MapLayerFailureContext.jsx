import { createContext } from 'react';

/**
 * How a map layer whose chunk failed to load says so (`MapCanvasLayers`): it reports its name here, and `MapView`
 * draws one note for all of them. Null outside `MapView`.
 *
 * @type {import('react').Context<?function(string): void>}
 */
export const MapLayerFailureContext = createContext(null);
