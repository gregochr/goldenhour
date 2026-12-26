import { useSyncExternalStore } from 'react';
import { subscribeTravelWrites, travelWrites } from '../utils/travelWrites.js';

/** The travel-day writes that are out and the refused removals, redrawn when they change. */
export default function useTravelWrites() {
  return useSyncExternalStore(subscribeTravelWrites, travelWrites);
}
