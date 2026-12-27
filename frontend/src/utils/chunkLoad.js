/**
 * Marks a rejected lazy `import()` as a failure to LOAD, so `ChunkErrorBoundary`'s `onlyChunkErrors` can tell it from a
 * bug thrown while rendering. A render bug must reach the outer boundary (`PlanErrorBoundary` offers to clear the
 * cached data, which a reload alone cannot do); a chunk that did not arrive must not.
 *
 * @param {Promise<object>} importing the `import()` to watch
 * @returns {Promise<object>} the same module, or the same rejection carrying {@code isChunkLoadError}
 */
export default function asChunkLoad(importing) {
  return importing.catch((error) => {
    const failure = error instanceof Error ? error : new Error(String(error));
    failure.isChunkLoadError = true;
    throw failure;
  });
}
