/** A LockManager as browsers have it, as far as used here: exclusive FIFO per name, shared, query. */
export default function fakeLockManager() {
  const tails = new Map();
  const held = new Set();
  const hold = async (name, callback) => {
    const lock = { name };
    held.add(lock);
    try {
      return await callback(lock);
    } finally {
      held.delete(lock);
    }
  };
  return {
    query: () => Promise.resolve({ held: [...held] }),
    request: (name, options, callback) => {
      if (options.mode === 'shared') return hold(name, callback);
      const task = callback ?? options;
      const before = tails.get(name) ?? Promise.resolve();
      let granted = false;
      const run = before.then(() => {
        if (options.signal?.aborted) return undefined;
        granted = true;
        return hold(name, task);
      });
      tails.set(name, run.catch(() => {}));
      if (!options.signal) return run;
      const gaveUp = new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          if (!granted) reject(new DOMException('aborted', 'AbortError'));
        });
      });
      return Promise.race([run, gaveUp]);
    },
  };
}
