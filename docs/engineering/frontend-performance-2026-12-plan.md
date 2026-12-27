# Frontend performance, December 2026: plan

Status: **in progress.** Written 2026-12-27 against `c420775`. Follows `performance-review-2026-10-plan.md`, whose
polling, 304 and pan work was re-checked and has held (idle for 8 s: no long tasks, no requests).

Measured on the production build behind `nginx.conf`, with the E2E seed scaled to 252 places in 14 regions, 4× CPU
throttle, headless Chromium with **no GPU** (canvas milliseconds are inflated; paint counts and pixel counts are not).

| # | Finding | Measured | Phase |
|---|---|---|---|
| 1 | The heat field's soft route blurs on backing-store-sized surfaces (`heatFieldKernel.js` `paint`, `applySoftMask`) | per window step: phone ~485 ms, desktop ~1,560 ms; half-size prototype ~225 / ~470 ms | P1 |
| 2 | Reopening the map on another window paints the field twice (up to 4× on desktop): a door moves `date` in its own batch, `eventType` follows in an effect, so the first paint is the new date with the OLD event | paint counts; `points,unrated,conf` then `points,unrated` | P1 |
| 3 | `toLocaleDateString` builds a formatter per call (`comingUpFeed.js` most) | ~140 ms of a throttled warm load; 48 µs against 0.5 µs a call | P1 |
| 4 | `propTypes` ship; React 19 ignores them | 1,028 blocks; entry −9.5 KB gzip, map −9, Operations −13 | P1 |
| 5 | Layout shift while loading: This week's cards push Further ahead and the footer down | CLS up to 0.89 phone, 0.53 desktop | P2 |
| 6 | nginx skips compression when a proxy sends `Via` (`gzip_proxied` defaults to off), and Tomcat never compresses a strong-ETag reply | briefing 1.55 MB against 81 KB | P3a |
| 7 | The almanac is fetched twice at load while a warning is live | 1 extra request | P3a |
| 8 | Briefing + forecasts (~6.7 MB as UTF-16) cannot both fit iOS's ~5 MB `localStorage` | `swrCache.js` documents it | P3b |

Not in this series (not asked for): an entry-size ceiling in `check-entry-closure.mjs` and per-view CSS.

## P1 — one PR, no intended behaviour change except the wrong-event flash going away

1. **Soft surfaces at one px per CSS px.** In `paint`'s soft route the temp surface is sized at
   `min(canvas.width / w, 1)` px per CSS px, never the backing store's 2. `applySoftMask` already sizes from the
   surface it is handed. The hard-clip route (thumbnails), `heatFieldMasks` (hatches need their crispness), the
   coastline and the rings are untouched. A DPR 1 display is unchanged.
2. **Date and event land in the same commit.** When a new handoff nonce carries a solar window, `eventType` is adopted
   during render (the `yieldSeenRowId` pattern already in `MapView`), before anything paints; the landing effect stays
   and becomes idempotent. Night doors do not move the date and keep today's path. Test: no committed render hands
   `MapHeatLayer` a window that is neither the old one nor the target.
3. **Shared formatters.** One memoised helper keyed by options. ⚠️ `Intl.DateTimeFormat#format` THROWS on an invalid
   date where `toLocaleDateString` returns `Invalid Date`, and `toLocaleString` adds default fields differently; an
   equivalence test covers both. Convert the reader-facing call sites; admin-only ones may stay.
4. **Strip `X.propTypes = …` in `vite build` only** (`apply: 'build'`), so dev and Vitest keep them.

## P2 — layout shift

While This week has nothing drawn (briefing loading, strip chunk loading, or first draw held), the section reserves its
height and Further ahead stays undrawn. The metric is CLS over cold and warm loads at 390 and 1440 px, at least five of
each; target under 0.1 on warm loads. Designed and measured before it is built.

## P3a — small fixes

- `nginx.conf`: `gzip_proxied any`.
- `useComingUpFeed`: the first warning set to arrive is the baseline, not a change, when it was asked for alongside the
  first almanac request. A failed first warnings read keeps today's refetch.

## P3b — forecasts cache to IndexedDB

The briefing keeps `localStorage` (its synchronous hydrate IS the instant paint). Only `forecasts` moves, so the two stop
competing. Same keys, 12 h age, role scoping, generation guard and logout sweep; failure falls back to no cache.

## Phase log

| phase | PR | before → after |
|---|---|---|
