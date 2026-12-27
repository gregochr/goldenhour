import { describe, expect, it, vi } from 'vitest';
import createRefusalStore from '../utils/refusalStore.js';

/** A store with a listener counting what it publishes. */
function watched() {
  const store = createRefusalStore();
  const listener = vi.fn();
  const stop = store.subscribe(listener);
  return { store, listener, stop };
}

describe('refusalStore', () => {
  it('holds one refusal per key, however often the same try is kept', () => {
    const { store } = watched();
    const token = store.begin('a');
    store.keep(token, 'first', 'x');
    store.keep(token, 'second', 'x');

    expect(store.snapshot()).toEqual([{ key: 'a', message: 'second', about: 'x', said: false }]);
  });

  it('tells nobody when there is nothing to drop', () => {
    const { store, listener } = watched();
    store.drop((key) => key === 'missing');
    expect(listener).not.toHaveBeenCalled();
  });

  it('marks a later refusal said even when an earlier one already is', () => {
    const { store } = watched();
    store.keep(store.begin('a'), 'one');
    store.markSaid();
    store.keep(store.begin('b'), 'two');
    store.markSaid();

    expect(store.snapshot().map((one) => one.said)).toEqual([true, true]);
  });

  it('stops telling a listener that has unsubscribed', () => {
    const { store, listener, stop } = watched();
    stop();
    store.keep(store.begin('a'), 'one');
    expect(listener).not.toHaveBeenCalled();
  });
});
