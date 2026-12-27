# Frontend performance, December 2026: plan

Status: **shipped 2026-12-27, except P3b (on hold).** Written against `c420775`. Follows `performance-review-2026-10-plan.md`, whose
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

## P4a — entry size limit (lands after P1b; reviewed 2026-12-27)

`check:entry` fails when the gzip total of the files `index.html` references passes its ceiling, JS and CSS separately.
The numbers and a pure `overCeiling` live in `scripts/entryBudget.mjs`: measured after P1b, plus 3 KB for JS and 1 KB for
CSS. Raising one is a deliberate edit in the PR that needs it. AuthPages does not count (lazy, precached only for offline
sign-in). Tailwind stops scanning `src/test` first (`@source not`, −1.5 KB gzip), or every new test could move the CSS.

## P4b — map-only CSS leaves the entry (lands last; reviewed 2026-12-27)

Trial build: entry CSS 60,964 → 46,438 bytes gzip. First visits only; returning readers have it precached. A SOURCE split
(`src/map.css`, imported by `WindowFirstMapPane.jsx`), not a build plugin, which would hide the order from dev and tests.
- **Criterion:** every selector carries at least one class no non-map module mentions, and no later staying rule ties with
  it on the same element. Mixed selector lists, tokens and `@keyframes` stay. A guard test walks the import graph.
- `@reference "./index.css"` is required: without it Tailwind skips the file and drops its `color-mix` fallbacks.
- Never wrap it in `@layer`: unlayered `leaflet.css` and every staying rule would beat it.
- ⚠️ `.wf-callout-actions .wf-btn.wf-place-go` stays: it ties with `.wf-place-go-row .wf-btn.wf-place-go` and must lose.
- The idle preload applies the sheet on This week, so the computed-style comparison has three states: This week and
  Operations with the map chunk blocked, This week after the preload, and the map view.

## Phase log

| phase | PR | before → after |
|---|---|---|
| P1a | #2735 | phone step's kernel work roughly halved; a door never paints a wrong window |
| P1b | #2737 | first-load JS 287.3 to 275.8 KB; all JS 756.2 to 711.7 KB; a formatted date 51 to 0.85 µs |
| P3a | #2736 | a reply through a proxy 20,010 to 101 bytes; one almanac request; a "Further ahead" jump no longer lands 40 px off on a phone when the feed is slow |
| P4a | #2741 | `check:entry` fails over a JS or CSS ceiling (`scripts/entryBudget.mjs`); test files no longer feed Tailwind (CSS -1.5 KB) |
| P2 | #2739 | see the table below |
| P4b | #2747 | render-blocking CSS 59.8 to 45.7 KB; the map's own sheet (15 KB) loads with the map |

Everything together, `c420775` against `main` plus #2747, same session, 252 places, Pro, medians. Phone is 390 px at DPR 3
with 4x CPU; loads add Fast 4G. Desktop is 1440 px at DPR 2, with 4x CPU for the map step only. KB here is 1,000 bytes, gzip.

| | before | after |
|---|---|---|
| Changing the map's window, main-thread long tasks, phone | 624 ms | 257 ms |
| The same, desktop | 1,814 ms | 462 ms |
| Layout shift (CLS), first load, phone / desktop (one load each) | 0.90 / 0.59 | 0.01 / 0.04 |
| Layout shift, repeat load, phone / desktop | 0.23 (up to 0.85) / 0.19 | 0.10 / 0.04 (up to 0.11) |
| First card painted, repeat load, phone / desktop | 1,929 / 1,147 ms | 1,910 / 1,090 ms |
| First-load JS / CSS | 287.2 / 60.2 KB | 278.4 / 45.1 KB |

- **Repeat loads are steadier, not faster.** The first card is within noise; the gains are the map, the jump and the
  bytes. First-load JS includes about 2.6 KB that later features (#2739, #2742, #2743) added after P1b.
- ⚠️ **Time the paint, not the DOM.** On P2 a "card is in the DOM" clock read 100 to 150 ms slower; the frame that showed
  the card was no later.
- The remaining repeat-load shift on a phone is a warning lane arriving after the 400 ms cap, accepted in P2.
- **Not verified:** Safari on a real iPhone (heat field glow and coastline), a real GPU, the aurora bloom's two passes.
- **P3b** waits for one check on a real iPhone: whether Safari's console prints `[swrCache] dropped "…"`. If both the
  `briefing:` and `forecasts:` entries are kept, drop P3b.
