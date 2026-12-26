/**
 * The one place a form's lock is applied: every action given here does nothing while the form is held (a save or an
 * add is out). `isHeld` is asked at the press, not at render, so two presses in one tick are answered correctly.
 *
 * <p>A wrapper keeps its identity for as long as the action it wraps does.
 */
import { useMemo } from 'react';

const wrap = (isHeld, cache, action) => {
  if (!cache.has(action)) {
    cache.set(action, (...args) => (isHeld() ? undefined : action(...args)));
  }
  return cache.get(action);
};

/**
 * @param {() => boolean} isHeld whether the form is held now; it must keep one identity (read refs in it)
 * @param {Object<string, Function>} actions the actions by name
 * @returns {Object<string, Function>} the same names, each ignoring its call while held
 */
export default function useHeldActions(isHeld, actions) {
  const cache = useMemo(() => new WeakMap(), []);
  return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, wrap(isHeld, cache, action)]));
}
