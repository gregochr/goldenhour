# Frontend performance, December 2026: plan

Status: **in progress.** Written 2026-12-27 against `c420775`. Follows `performance-review-2026-10-plan.md`, whose
polling, 304 and pan work was re-checked and has held (idle for 8 s: no long tasks, no requests).

Measured on the production build behind `nginx.conf`, with the E2E seed scaled to 252 places in 14 regions, 4× CPU
throttle, headless Chromium with **no GPU** (canvas milliseconds are inflated; paint counts and pixel counts are not).

| # | Finding | Measured | Phase |
|---|---|---|---|
| 1 | The heat field's soft route blurs on backing-store-sized surfaces (`heatFieldKernel.js` `paint`, `applySoftMask`) | per window step: phone ~485 ms, desktop ~1,560 ms; half-size prototype ~225 / ~470 ms | P1a |
| 2 | Reopening the map on another window paints the field twice (up to 4× on desktop): a door moves `date` in its own batch, `eventType` follows in an effect, so the first paint is the new date with the OLD event | paint counts; `points,unrated,conf` then `points,unrated` | P1a |
| 3 | `toLocaleDateString` builds a formatter per call (`comingUpFeed.js` most) | ~140 ms of a throttled warm load; 48 µs against 0.5 µs a call | P1b |
| 4 | `propTypes` ship; React 19 ignores them | 1,028 blocks; entry −9.5 KB gzip, map −9, Operations −13 | P1b |
| 5 | Layout shift while loading: This week's cards push Further ahead and the footer down | CLS up to 0.89 phone, 0.53 desktop | P2 |
| 6 | nginx skips compression when a proxy sends `Via` (`gzip_proxied` defaults to off), and Tomcat never compresses a strong-ETag reply | briefing 1.55 MB against 81 KB | P3a |
| 7 | The almanac is fetched twice at load while a warning is live | 1 extra request | P3a |
| 8 | Briefing + forecasts (~6.7 MB as UTF-16) cannot both fit iOS's ~5 MB `localStorage` | `swrCache.js` documents it | P3b |
| 9 | The first-load closure grew from ~219 KB gzip (October) to 324 KB with no check noticing | `check:entry` prints the total, never fails on it | P4a |
| 10 | One render-blocking stylesheet, 60 KB gzip, about 16 KB of it for the map view alone | rule sizes by class prefix | P4b |

P4 was added at the owner's request on 2026-12-27.

## P1a — map painting (reviewed 2026-12-27)

1. **Soft surfaces at one px per CSS px**, in `paint`'s soft route only. ⚠️ Canvas `ctx.filter` lengths are bitmap px and
   ignore the transform, so shrinking the surface alone doubles the visible blur at DPR 2 (the prototype behind the
   timings above did exactly that). Every blur length on the reduced surface is multiplied by `softScale / backingScale`;
   the hard-clip route and `heatFieldMasks` keep 1. Full size stays where `ctx.filter` is unsupported.
2. **The door's window is adopted during render**, in `useMapWindowState`: event, override flag and `localNightDate`
   together (the event alone lets `useLiveOnlyNight` win with a stale flag), in `applyDoorWindow`'s own order
   (`keepWindow`, `night`, `eventType`, else auto). The landing effect stays. The promise is "no wrong window", not "one
   paint": the landing's floor, scope and lens still follow in a second commit.

## P1b — date formatters and propTypes

3. **Shared formatters**, memoised by option content. `Intl` throws on an invalid date and the `toLocale*` methods add
   default fields differently; an equivalence test covers each option set.
4. **Strip propTypes in `vite build` only**, including the shared shape constants left unread.

## P2 — layout shift

Further ahead is not displayed until the strip has committed or can never commit; a separate reserve below This week
keeps the footer under the fold meanwhile. `useThisWeekDrawn` owns the phases (`waiting`, `slow`, `drawn`, latched).
The first-draw cap stays at 400 ms: cached cards must not appear later in exchange for a steadier page. Measured before it
is built; target CLS under 0.1 on warm loads.

## P3a — small fixes

- `nginx.conf`: `gzip_proxied any`.
- The almanac is asked for once the first warnings read has settled (capped at 3 s). ⚠️ Rejected: treating the first
  warning set as a baseline and skipping its refetch. The almanac is normally answered first, so a warning ingested
  between the two answers would never reach Further ahead, breaking the licence's bound.

## P3b — forecasts cache to IndexedDB: ON HOLD

The case rests on an iOS quota nobody has measured, and an async hydrate makes warm loads slower wherever both payloads
already fit. First check a real iPhone for the existing `[swrCache] dropped "…"` warning; if neither key is dropped, do
not build it. If it is built: a synchronous localStorage marker must gate the IndexedDB record (so a logout holds across a
reload), reads are capped, and a late hydrate never overwrites a network answer.

## P4a — entry size limit (lands after P1b)

`check-entry-closure.mjs` fails when the entry closure's gzip total, JS and CSS each against its own ceiling, passes the
number committed beside it. The ceilings are the measured size after P1b plus about 3 KB; raising one is a deliberate edit
in the PR that needs it, and the failure message says so and names the largest files. A cleanup lowers it.

## P4b — map-only CSS leaves the entry (lands last)

Rules whose every class is used only by modules behind the map view's `lazy()` boundary move from `src/index.css` to a
stylesheet the map chunk imports. Vite's preload awaits a lazy chunk's CSS, so the map never paints unstyled.
- A rule moves only if it is proven map-only. Shared rules, tokens, `@theme`, `@layer base` and reduced-motion or theme
  blocks covering both stay.
- The moved sheet loads after the entry's, so equal-specificity ties flip. Proof is a computed-style comparison of every
  element on This week and the map view, 390 / 768 / 1440 px, both themes, before and after.
- About 30 tests read `index.css` as text and `controlsStandard` scans it: they must see both files.
- The P4a CSS ceiling comes down with it.

## Phase log

| phase | PR | before → after |
|---|---|---|
