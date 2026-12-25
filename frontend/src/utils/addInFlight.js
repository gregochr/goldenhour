/**
 * Whether an add location request is out, kept outside React: leaving the Locations tab (or Operations) unmounts the
 * add form, and a second Add press on a fresh form would send the same place again while the first is still out.
 */
import { useSyncExternalStore } from 'react';

let out = false;
const listeners = new Set();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** @returns {boolean} whether an add is out */
export const isAddOut = () => out;

/** @param {boolean} value whether an add is out */
export function setAddOut(value) {
  out = value;
  listeners.forEach((listener) => listener());
}

/** @returns {boolean} {@link isAddOut}, re-rendering the caller when it changes */
export const useAddOut = () => useSyncExternalStore(subscribe, isAddOut);
