import { createContext } from 'react';
import { NO_CARD_MEMORY } from '../utils/cardMemory.js';

/** The place card's memory (`utils/cardMemory.js`), provided by `MapView` around the map's layers. */
export const CardMemoryContext = createContext(NO_CARD_MEMORY);
