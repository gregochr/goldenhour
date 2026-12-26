import { useLayoutEffect } from 'react';
import { beforeEach } from 'vitest';
import { useAsk } from '../context/AskContext.jsx';

/**
 * The Ask context's value as last committed: one object, emptied and refilled with the value's own properties on
 * each commit, so read a property off it rather than keeping or comparing the object. Cleared before each test of
 * the importing file, and by {@link resetLatestAsk} where a helper mounts a fresh tree.
 */
export const latestAsk = {};

/** Forgets the last tree's value. */
export function resetLatestAsk() { Object.keys(latestAsk).forEach((key) => delete latestAsk[key]); }

beforeEach(resetLatestAsk);

/** Renders nothing; keeps {@link latestAsk} up to date. Each suite renders it inside its own `AskProvider`. */
export function CaptureAsk() {
  const value = useAsk();
  // In an effect, not the render: a render must not write outside the component. A layout one: it runs in
  // the commit itself, so once the DOM shows a value this copy holds it too.
  useLayoutEffect(() => {
    resetLatestAsk();
    Object.assign(latestAsk, value);
  });
  return null;
}
