import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { filterManifest, requiredPrecache } from './scripts/precacheClosure.mjs';
import { createBundleErrorRecorder } from './scripts/bundleErrorRecorder.mjs';
import { stripPropTypesPlugin } from './scripts/stripPropTypes.mjs';

// `loadEnv`, not bare `process.env`. Vite's .env files populate `import.meta.env` for CLIENT
// code; this config runs in Node, where `process.env` holds only what the shell exported. So a
// VITE_API_TARGET written into frontend/.env.local — the mechanism the CHANGELOG documents for
// pointing local dev at the backend — silently did nothing, the proxy fell back to the Docker
// port 8082 while application-local.yml listens on 8083, and every API call 502'd at the login
// screen. That is what "no local browser path past the login page" was.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_TARGET || 'http://localhost:8082';
  let outDir = resolve(process.cwd(), 'dist'); // replaced by configResolved above
  // Lets the precache step below rethrow a bundling error instead of masking it with its own.
  const bundleErrors = createBundleErrorRecorder();
  return {
  plugins: [
    react(),
    bundleErrors.plugin,
    // React 19 ignores propTypes, so the production build drops them (dev and Vitest keep them: apply 'build').
    stripPropTypesPlugin({ srcDir: resolve(process.cwd(), 'src') }),
    // Captures the RESOLVED output directory for the precache transform below (a custom
    // `build.outDir` or `--outDir` would otherwise be missed).
    {
      name: 'precache-out-dir',
      configResolved(config) {
        outDir = resolve(config.root, config.build.outDir);
      },
    },
    // Service worker that precaches the app shell so a refresh paints from disk instead of
    // waiting on the network. Deliberately scoped:
    //  - PRECACHE only the critical shell (html, css, fonts, entry + react chunks). The heavy
    //    optional chunks (ManageView, leaflet ~165K) are lazy-loaded by
    //    design, so precaching them would download ~800K on every deploy for a user who may
    //    never open the Map or Manage views. They are runtime-cached on first actual use.
    //  - NEVER cache /api. The stale-while-revalidate cache and ETags (#22/#23) already own
    //    that, and a cached API response would be a stale-data and cross-account hazard. With
    //    no matching handler, those requests (including the SSE streams, which must never be
    //    buffered) pass straight through to the network.
    //  - autoUpdate so a deploy can't strand a user on a stale shell.
    VitePWA({
      registerType: 'autoUpdate',
      // Web-app manifest so the app can be installed / added to a Home Screen. Icons are the fell-sunrise
      // mark (amber sun behind an ink ridge on #0E141B; see public/favicon.svg): the 192 and 512 squares
      // are opaque, purpose "any", and pwa-maskable-512x512.png is a separate full-bleed variant with the
      // mark scaled to 0.72 so it sits inside the r=205 safe circle and Android's adaptive-icon mask never
      // crops it.
      // Theme/background match the dark UI (--color-bg) so the splash and status bar don't flash
      // white on launch.
      // No `includeAssets`: favicon/apple-touch-icon are served on demand rather than precached.
      // The manifest icons ARE precached — the plugin injects manifest assets into the
      // precache and neither globIgnores nor omitting includeAssets overrides that. Accepted as the
      // price of installability: it's a one-off per deploy, and an installable PWA wants its icons.
      manifest: {
        name: 'PhotoCast — Golden hour, forecast and ranked by AI',
        short_name: 'PhotoCast',
        description: 'Sunrise, sunset, and aurora photography forecasts for your locations.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#0E141B',
        theme_color: '#0E141B',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Every built script is a candidate; `manifestTransforms` keeps only what a cold start and
        // an offline sign-in need: the chunks `dist/index.html` references, AuthPages, and the whole
        // STATIC import closure of both (`scripts/precacheClosure.mjs`). AuthPages is lazy, so
        // without its closure (PasswordInput ...) an offline reload to sign-in hits the chunk error
        // boundary. The old `rolldown-runtime-*` glob matched nothing (Rolldown inlines its
        // runtime) and is gone. Workbox runs after the bundle is written, so dist/index.html exists;
        // if it does not, the build fails rather than precaching a shell that cannot paint.
        globPatterns: ['**/*.{css,html,woff2}', 'assets/*.js'],
        manifestTransforms: [
          async (entries) => {
            const htmlPath = resolve(outDir, 'index.html');
            // Workbox still runs after a failed bundle: this rethrows that error, else requires index.html.
            bundleErrors.assertIndexHtml(htmlPath);
            const readChunk = (url) => {
              const file = resolve(outDir, url);
              return existsSync(file) ? readFileSync(file, 'utf8') : null;
            };
            const required = requiredPrecache(
              readFileSync(htmlPath, 'utf8'),
              entries.map((entry) => entry.url),
              readChunk,
            );
            return filterManifest(entries, required);
          },
        ],
        navigateFallback: '/index.html',
        // API and actuator requests must never be answered with the SPA shell.
        navigateFallbackDenylist: [/^\/api/, /^\/actuator/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Lazy route/vendor chunks and any other build asset. These filenames are
            // content-hashed, so a cache hit is always the right bytes — CacheFirst is safe and
            // makes the second visit to the Map/Manage views instant.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'photocast-assets',
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        // Split stable vendors into their own cacheable chunks so (a) they download in
        // parallel with app code and (b) an app-only deploy doesn't invalidate them.
        //
        // These are PRIORITY GROUPS (rolldown `codeSplitting`), not a first-match function. The old
        // `manualChunks` rule pulled React into the `leaflet` chunk, so the entry statically imported
        // `leaflet` (~47 KB gzip) and `leaflet.css` (~6 KB gzip, render-blocking) for every reader.
        // With React in its own highest-priority group, `leaflet` holds only Leaflet and its React
        // bindings, is reached only behind the Map view's lazy() boundary, and its CSS is injected
        // with it. `scripts/check-entry-closure.mjs` fails CI if that regresses.
        codeSplitting: {
          groups: [
          { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
          {
            name: 'leaflet',
            test: /node_modules[\\/](leaflet|react-leaflet|@react-leaflet)[\\/]/,
            priority: 20,
          },
          // `d3-geo` is imported by the heat field kernel, whose only consumer is the Plan tab's heat
          // strip. This group keeps it (and `d3-array`, which `d3-geo` depends on) in its own small
          // chunk. recharts, which used to share the d3 modules, is no longer a dependency.
          { name: 'geo', test: /node_modules[\\/](d3-geo|d3-array)[\\/]/, priority: 15 },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/actuator': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    css: false,
    globals: true,
    exclude: ['**/node_modules/**', '**/e2e/**', '**/.stryker-tmp/**'],
    // ⚠️ Raised from Vitest's 5000 ms default, because the suite's OWN async ceiling is 4000 ms and
    // the two were incoherent. `setup.js` sets `asyncUtilTimeout: 4000` so a cold `React.lazy`
    // boundary has room; a Plan-shell test crosses two of them in sequence, which a 5000 ms budget
    // could never hold — so the test died before either `findBy*` reached its own ceiling or could
    // name the wait that was stuck. What that looked like: `Test timed out in 5000ms`, pointing at
    // the `it(` line and nothing else. Reproduced by running the full suite three times
    // concurrently under a 16-process CPU load: 3 of 3 runs failed, on the FIRST test of three
    // different shell files, while those files passed alone in six seconds.
    //
    // **Why the first test and not the others.** It is the one that finds the module registry cold,
    // so it pays the shell's four `lazy()` chunks for the whole file. Measured under a 20-process
    // load: its first `findByTestId('wf-heat-strip')` took 1051 ms and its first
    // `findByTestId('window-sheet')` 797 ms, where every later call in the same file took 3.5 ms and
    // 50 ms.
    //
    // ⚠️ **Warming those chunks in a `beforeAll` was built, measured and then DELETED — do not
    // rebuild it.** It works, and it is not needed. With the warm-up neutralised and this ceiling in
    // place, the same reproduction is green 3 of 3 with a worst first test of 5744 ms; with the
    // warm-up it is 5065 ms. That is a 12% tail reduction on a budget with 2.7x headroom, bought for
    // a helper, a conformance test and a hook in thirteen files — whose membership rule ("renders
    // the real shell", not "imports it") an adversarial review found wrong at BOTH ends on the first
    // attempt. A mechanism that is easy to get wrong and changes no outcome is not worth carrying.
    // The timeout alone is necessary and sufficient; the warm-up alone is neither (it left 4 of the
    // 9 original failures standing).
    //
    // **Why 20000, and not 10000.** Across six concurrent-suite runs under this load the worst first
    // test measured 7412 ms (`WindowFirstShellSheet`), with 5744 / 6421 / 7339 ms close behind on
    // four different files. A 10 s ceiling would sit 1.35x above an observation that has already
    // moved 1.7x between runs on the same machine; 20 s is ~2.7x, and a shared runner or a busier
    // laptop has no ceiling this measurement establishes.
    //
    // ⚠️ **The cost is not just "a hang takes 20 s to report".** A tight per-test budget is also the
    // only performance-regression detector this suite has, and THIS DEFECT IS THE PROOF: a per-file
    // cost hiding inside a per-test budget was discoverable only because the budget was tight enough
    // to fail on it. After this raise, a shell test that regresses to 6 s or 12 s passes silently.
    // Accepted deliberately, and written down here rather than discovered later. Two things blunt
    // it: Testing Library's own 4000 ms ceiling still caps the ordinary "element never appears"
    // case, so most failure latencies are unchanged; and the frontend CI job now carries a
    // `timeout-minutes` so a genuine hang cannot run up the runner's clock.
    testTimeout: 20000,
    // Coverage floor (CI runs `npm run test:coverage`). Two layers:
    //  1. Global, measured 2026-11-04 (after the per-file branch tests): lines 99.55%, statements 98.72%,
    //     functions 98.79%, branches 95.91%, rounded down.
    //  2. Per file: every file in src/** must reach 95% lines and 90% branches (a glob entry with `perFile`), so a new file must
    //     arrive with tests. The two files whose remaining branches truly cannot be reached carry their own
    //     measured figure in a glob entry below, with the reason beside it, instead of being excluded.
    // Raise these when coverage rises; never lower them without the owner's say-so.
    coverage: {
      provider: 'v8',
      // `include` (not the removed `all`) makes files that no test imports count as 0%.
      include: ['src/**/*.{js,jsx}'],
      exclude: [
        'src/test/**', // test setup and helpers, not product code
        'src/**/*.test.{js,jsx}', // the tests themselves
        'src/main.jsx', // bootstrap that mounts <App/> into the page; nothing to unit-test
      ],
      // lcov feeds the CI changed-lines check (diff-cover); see dev-and-testing.md.
      reporter: ['text-summary', 'json-summary', 'lcov'],
      reportOnFailure: true,
      thresholds: {
        lines: 99,
        statements: 98,
        functions: 98,
        branches: 95,
        // Everything except the two files below: 95% lines and 90% branches each.
        'src/**/!(TurnstileWidget|StartRunScope).{js,jsx}': {
          perFile: { lines: 95, branches: 90 },
        },
        // 81%: the remaining branches are the SSR `document` guard, a null container ref, a widget id the once-only
        // effect can never already hold, and `!cancelled` re-checks after the cleanup has cleared the poll.
        'src/components/TurnstileWidget.jsx': { perFile: { lines: 95, branches: 81 } },
        // 87%: `if (allRef.current)` null arm in an effect; React always sets the ref before the effect runs.
        'src/components/runs/StartRunScope.jsx': { perFile: { lines: 95, branches: 87 } },
      },
    },
  },
  };
});
