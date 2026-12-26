import { useLayoutEffect } from 'react';
import { beforeEach } from 'vitest';
import { useAsk } from '../context/AskContext.jsx';

/**
 * The Ask context's value as last committed. A live binding: an importer reads the current value under whatever
 * name it imports it as. Cleared before each test of the importing file, and
 * by {@link resetLatestAsk} where a helper mounts a fresh tree.
 */
export let latestAsk;

/** Forgets the last tree's value. */
export function resetLatestAsk() { latestAsk = undefined; }

beforeEach(resetLatestAsk);

/** Renders nothing; keeps {@link latestAsk} up to date. Each suite renders it inside its own `AskProvider`. */
export function CaptureAsk() {
  const value = useAsk();
  // In an effect, not the render: a render must not write outside the component. A layout one: it runs in
  // the commit itself, so once the DOM shows a value this copy holds it too.
  useLayoutEffect(() => { latestAsk = value; });
  return null;
}
