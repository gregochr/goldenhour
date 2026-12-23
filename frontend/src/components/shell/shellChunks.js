import { lazy } from 'react';

/**
 * `WindowFirstShell`'s lazy chunks and the warmers that prefetch them. Imported by the shell and its `shell/` children only, never by a lazy
 * chunk such as `WindowFirstMapPane` (the entry chunk must not gain, or lose, a static edge by this file). Each
 * `lazy()` is declared once, here, at module scope. The `Suspense` boundaries and mount conditions are the shell's, or
 * its `shell/` children's: `ShellAsk*` for Ask's dock and sheet, `ShellFind`, `ShellAreaSheet` and
 * `ShellLocationSheet` for their dialogs' boundaries.
 */

/**
 * The heat strip, behind a lazy boundary for chunk hygiene.
 *
 * <p>{@code AppMain} imports this shell STATICALLY (unlike `MapView`, `WindowFirstMapPane`,
 * and `ManageView`, which are all `lazy()`), so a static import here would put the
 * strip — and through it `heatField.js`'s `d3-geo` and `topojson-client` — in the entry chunk for
 * every reader. Measured: a 24.14 KB / 9.19 KB-gzip `geo` chunk, fetched render-blocking on first
 * paint, for a strip that always renders below the fold. Lazy keeps that chunk out of the entry.
 *
 * <p>The fallback is {@code null} rather than a skeleton: the strip's own canvases paint
 * asynchronously anyway (they wait on the vendored topology), so a placeholder would be a second
 * loading state for the same wait. The window rows below are unaffected either way.
 */
export const WindowFirstHeatStrip = lazy(() => import('../WindowFirstHeatStrip.jsx'));

/**
 * Search, lazily — it is a dialog, so it is not on any first-paint path, and it drags in nothing
 * the shell already has (the matching lives in {@code planSearch.js}).
 */
export const PlanSearch = lazy(() => import('../PlanSearch.jsx'));

/**
 * An area's spots (find-and-favourites-plan.md F2): a dialog reached only from an Areas row in Find, so it is lazy
 * for the same reason search is.
 */
export const AreaSheet = lazy(() => import('../AreaSheet.jsx'));

/**
 * The four-day location sheet, on the same terms — a dialog, mounted only while open (P8).
 *
 * <p>Lazy for the reason search is, and for one more: it pulls in {@code locationSheet.js} and the
 * slot-time index, neither of which any other surface reads. A reader who never searches for a
 * place never downloads them.
 */
export const LocationFourDaySheet = lazy(() => import('../LocationFourDaySheet.jsx'));

/**
 * Ask PhotoCast's dock and sheet, lazily (performance plan P2d). Both draw only once a reader opens
 * them, and they are what pull in the whole conversation (`AskConversation` and its cards), so a
 * reader who never asks never downloads it. The shell reads their identifiers from {@code askIds.js}
 * so those two constants do not drag the components in. {@code AskContext}, the entry fields, the bar
 * and the upsell popover stay eager: they are the way in, and small.
 */
const loadAskDock = () => import('../ask/AskDock.jsx');
const loadAskSheet = () => import('../ask/AskSheet.jsx');
export const AskDock = lazy(loadAskDock);
export const AskSheet = lazy(loadAskSheet);
/** Prefetch on the field's pointer-enter and focus; a failure is swallowed, `lazy` retries when it renders. */
export const warmAskDock = () => { loadAskDock().catch(() => {}); };
export const warmAskSheet = () => { loadAskSheet().catch(() => {}); };

/**
 * Warms the three lazy dialog chunks that can be STACKED over another layer.
 *
 * <h2>⚠️ This is a correctness mitigation, not a speed one</h2>
 *
 * <p>Since M5 a covered layer is {@code inert} — and {@code stacked} is derived from the shell's
 * intent, which is synchronous, while the layer doing the covering arrives when its chunk does. With
 * {@code fallback={null}} that left one dialog and zero live layers for the whole fetch (measured with the sheet's
 * chunk throttled to 2.5 s). Each of these dialogs now has a stand-in ({@code DialogFallback}), which is the live
 * layer during the load: it is the modal and answers Escape. It is a bare scrim, so warming still matters, to keep
 * that wait usually too short to see.
 *
 * <p>Warming narrows the window on the routes that stack one layer over another: a spot row on the area sheet, a
 * map callout's {@code Four days here ›} and the masthead's ⌕ are each reachable only after the reader has already
 * read the layer they come from, so a warm started earlier has that reading time to finish. Opening Find does not
 * itself call this (opening the map view, a Your places row and Ask's open-in-plan do). It is idempotent (the module
 * registry dedupes), it is fire-and-forget, and a failure is the same failure the real import would have had.
 */
export function warmStackedChunks() {
  // Only the lazy ones. `WindowSpotSheet` is a static import and is already in the entry graph, which is why it
  // never shows the gap.
  import('../LocationFourDaySheet.jsx').catch(() => {});
  import('../PlanSearch.jsx').catch(() => {});
  import('../AreaSheet.jsx').catch(() => {});
}
