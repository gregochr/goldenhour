// Keeps a bundling error from being replaced by vite.config.js's precache guard. Vite closes the bundle
// even when bundling failed, and passes closeBundle no error, so vite-plugin-pwa runs its
// manifestTransforms anyway and a throw there about the missing index.html would be all the log showed.
// Kept free of Vite, like precacheClosure.mjs, so a unit test can drive the hooks directly.
// Known limit: an error thrown in a plugin's generateBundle or own buildEnd reaches neither hook here, so
// it still shows the precache message (the exit code is still non-zero).
import { existsSync } from 'node:fs';

/**
 * A recorder for one build: add `plugin` to the plugin list, then call `assertIndexHtml` from the precache step.
 *
 * @returns {{plugin: object, assertIndexHtml: (htmlPath: string) => void}}
 */
export function createBundleErrorRecorder() {
  let recorded = null;
  const record = (error) => {
    if (error && !recorded) recorded = error;
  };
  return {
    plugin: {
      name: 'bundle-error-recorder',
      buildStart() {
        recorded = null;
      },
      buildEnd: record,
      renderError: record,
    },
    /**
     * Throws the recorded bundling error if there is one (first, because a stale index.html may still be on
     * disk); otherwise throws when index.html is missing. A failed or incomplete build never passes.
     *
     * @param {string} htmlPath absolute path of the built index.html
     */
    assertIndexHtml(htmlPath) {
      if (recorded) throw recorded;
      if (!existsSync(htmlPath)) {
        throw new Error(`precache: ${htmlPath} not found; cannot derive the entry closure`);
      }
    },
  };
}
