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
      const run = (tails.get(name) ?? Promise.resolve()).then(() => hold(name, callback ?? options));
      tails.set(name, run.catch(() => {}));
      return run;
    },
  };
}
