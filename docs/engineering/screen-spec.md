# PhotoCast screen specification

**Status:** the single source of truth for PhotoCast's one screen, as of 2026-11-24, against v2.42.0 (`684e25b`). It **supersedes** the screen parts of these handoffs: `design_handoff_one_screen`, `design_handoff_places_and_watching`, `design_handoff_one_screen_polish`, `design_handoff_glance_to_map`, `design_handoff_find_and_favourites` (UI parts) and `design_handoff_weather_warnings` (placement parts). Where any of them disagrees with this document, this document wins. New ideas are judged against it, and it is amended rather than worked around.

**Owner rules:** no feature flags (the owner is the only user and adopts each change as it ships). **Be ruthless:** everything a change replaces is deleted in the same PR, including code, CSS, tests, E2E, docs and guide text.

## 1. The job
PhotoCast is **a workflow for planning a shoot**, not a set of data screens:

> **When** (Further ahead) → **which morning** (This week) → **where** (the map view) → **go** (callout, Leave by)

One screen, read top to bottom in that order. The map is a view opened *from* a sunrise or sunset, never a destination of its own.

## 2. Principles (cross-cutting; already in force, restated here)
- **Honesty:** a favourite, a watch or a warning never changes a rating, verdict, Best bet or ranking order beyond tie-breaks. A bad day looks bad.
- **The two-question rule:** what is happening (topics, warnings, tides) is never silenced by a stand-down; where is worth going (ratings) is.
- **Backend-heavy:** the client renders served fields. Any new client-side derivation needs a line in `architecture-decisions.md`.
- **Personal data** (favourites, watches) never rides an ETag-shared payload.
- **Lite vs Pro:** Pro features show Lite a `Pro` pill that opens a worded upsell. The backend's 403 is the real enforcement.
- **Phone first:** every decision is made at 390 × 844 first, then checked on desktop.

## 3. Shared patterns (one of each)
| Pattern | Rule |
|---|---|
| **Rating** | `★` means stars and nothing else (`4★`, `3★+`). |
| **Yours** (a bookmarked place or area, a watched date) | A **bookmark mark** (filled ribbon, lilac `#C9A0E8`), never `★`. The words are "Bookmark" / "Bookmarked" for places and "Watch" / "Watching" for dates. The mark is decorative; the accessible name carries the meaning. |
| **Warnings** | The Met Office level triangle plus the level word (see weather-warnings-plan). |
| **Expand in place** | An entry card opens below itself (`aria-expanded`). Controls such as Watch or Bookmark are real buttons *beside* the card's own button, never inside it. |
| **Motion** | One motion only: card → map view (§6.4). Everything else is instant. All of it respects `prefers-reduced-motion`. |
| **Empty state** | One dashed hint line that teaches the next action, dismissible, shown until the first save. |
| **Pro gate** | A `Pro` pill on the control; pressing it opens the worded upsell under it. |
| **Undo** | Every removal (unbookmark, unwatch) shows a toast with Undo, about 3 s. |
| **Side-column scale** (K6: the map's place panel and the Ask dock) | One scale for the two things that share the map's right-hand column, set as `--side-*` custom properties (`index.css`; the place panel defines them, the dock sets the same values on `.wf-ask-dock[data-band]`). On a laptop with a fine pointer, `(pointer: fine) and (not (any-pointer: coarse))`: **labels** (kickers such as Drive, Leave by, Ask, Asking about, Next question) sans 10 px, 600, sentence case, no letter-spacing (`--side-k`); **values and the context chip** sans 11 px, tabular numbers (`--side-val`); **rows** (suggestions, pick names, the panel's lines) 13 px at 36 px (`--side-row`, `--side-row-h`); **reading prose** (the write-up, answers) 14 px / 1.5 (`--side-prose`); **title** 16 px (`--side-title`, the panel's); **controls** (input, send, buttons) 34 px, 13 px text, radius `--r-ctl` 12 (`--side-ctl-h`, `--side-radius`), the masthead field's look. Everywhere else (the phone sheet, the tablet, and any reader with a coarse pointer, a touchscreen laptop included) inputs stay 16 px (iOS zooms on less) and targets stay 44 px. The media block sets properties only; the rules read them with today's value as the fallback. **Field border:** the masthead field (`.wf-askf`) and the dock's input draw their edge in `edge` (#64768B), as does the field shared with the phone sheet and the map peek: 3.97:1 on the page (#0E141B), 3.53:1 on the surface (#172029) and 3.12:1 on a chip (#1F2A36), over SC 1.4.11's 3:1. A locked field keeps a dashed `line`. Borders follow roles: a control's resting boundary is `edge`, a card's is `card-line` (transparent in dark; the surface step separates it), and a panel, callout, popover or divider takes `line`. |
| **Sky symbol** (SK2, `sky-symbols-plan.md`) | Our own inline SVG (`shared/SkySymbol`), drawn from the served `slot.sky`; each use has a word beside it (the card's sky row, the panel header) or one that screen readers hear (the pick's symbol, which is in the card's sentence, and the sheet's `sr-only` word); never a bare symbol, and never on map markers. Weather, not a rating: it never changes a verdict or colour. |
| **Type** (app, landing and guide) | Figtree for everything (400 to 800), in the app (Fell F1). Headings h1–h3 and the PhotoCast wordmark are 800 at −0.015em; labels are 600 and numbers that are data (times, ratings, heights, counts) use tabular figures. Sentence case: no monospace, no serif, no uppercase or letter-spaced labels. The landing and guide keep their own faces until the Fell landing phase (`docs/engineering/landing-guide-plan.md`). |
| **Day names** (Fell F5a, `utils/dayNames.js`) | One formatter, `dayName(date, today)` and `eventName(date, event, today)`, names every day on the screen. `Yesterday` (past windows only), `Today` and `Tomorrow` are followed by the date in a quieter weight ("Tomorrow  Wed 16"; the date is `DayName`'s `.wf-dn-date`); every other day is the short weekday and date ("Thu 17"). An event reads "Tomorrow sunrise" or "Thu 17 sunset" (the lead sunset is "Tonight sunset"), and a screen reader hears "Tomorrow, Wed 16". Never the full weekday ("Wednesday") and never lower case mid-label. It applies to the This week day headers (heat strip header and quiet fold), the best line, the Your places chips, the map title and stepper (with the window menu's day headings and the Earlier group) and the Find results' captions. Find still matches the full weekday as a search word ("wednesday sunset"); only the caption changed. "Today" is the UK civil date through `ukDateStr()`/`appNow()` (Rewind), never `new Date()`. **Out, by decision:** Further ahead (it spans ninety days and keeps the month: "Tue 22 Dec"), the outcome-rating copy and Operations; Ask keeps its own wording except the night word it shares with the map pill ("Mon 5 night"). |

### Controls (C1–C8)

One of each control, owner request 2026-11-28. The plan, the audit and the visual reference are in `docs/engineering/ui-controls-plan.md` and `docs/design/ui-controls/`; the guard is `frontend/src/test/controlsStandard.test.js`. "Phone" always means `max-width: 639px`, never `pointer: coarse`.

| | Rule |
|---|---|
| **C1 Close** | One `shared/CloseButton`: a drawn ✕ on a 28 px square (radius `--r-ctl` 12, no border, surface tint on hover, `focus` ring), target 32 px and 44 px on a phone. Label `Close <surface>`, tooltip `Close (Esc)`. `size="s"` (22 px) for notes, banners and toasts, labelled `Dismiss <what>`. A ✕ only closes: upsells keep "Not now", forms and confirmations keep "Cancel". No text "Close" or "Close · Esc" buttons. |
| **C2 Header order** | `‹ Back to <where>` (only when stacked) · title · icon actions (bookmark, help) · ✕ last. Escape closes the topmost layer, unchanged. |
| **C3 Marks** | Chevron ⌄/⌃ (`shared/Chevron`) expands in place: the whole row is the button, `aria-expanded`, rotates 180° in 150 ms, none under reduced motion. Tree rows turn › to ⌄. A bottom-docked panel that opens upward shows ⌃ closed, ⌄ open. Caret ▾ (`shared/Caret`, 8 px filled) opens a menu or popover. › goes to another view in PhotoCast, ↗ leaves it, ‹ goes back, ↑/↓ sort a table (`aria-sort` only where a real column header exists). No "Open", "Details" or "Show" word beside a chevron. |
| **C4 Buttons** | Primary (a solid `on` fill with `on-ink` text, at most one per surface; the amber `go` fill belongs to the map place panel's one go action, F5), secondary (1 px `edge`), quiet (text and hover tint). Height `--h-ctl` (34, 44 on a phone), radius `--r-ctl` 12. Pills (999) are for chips, filters, toggles and status, never actions. One class, `.wf-btn` with `--primary` / `--secondary` / `--quiet`; the Tailwind `btn-primary` / `btn-secondary` read the same tokens. |
| **C5 Choice** | On/off is a chip with `aria-pressed`. One of N is one segmented control (`.wf-seg`, a `role="group"` of `aria-pressed` buttons: no radiogroup, since arrow-key roving is not built). Checkboxes only in forms. |
| **C6 Help** | Always `GuideLink`, `size="default"` (24 px) or `size="compact"` (16 px drawn, 24 px target): a prop, never a parent override. It sits after the thing it explains. |
| **C7 Tokens** | Colour: the verdict words are `--color-verdict-5/-4` (#FFB35C, #F3C27A; a served tier's word, one token per tier, nothing else), status is `ok` / `caution` / `danger`, warm is good light only (`sun`, `ring-best`, `accent`); `verdict-3`, `verdict-go/-marginal/-standdown` and `badge-go/-maybe/-poor` are retired (Fell F3b). Radius `--r-badge` 4 · `--r-ctl` 12 (controls) · `--r-card` 16 (cards) · `--r-panel` 18 (panels) · `--r-pill` 999, 50% for round icons. Height `--h-ctl` 34/44 · `--h-chip` 28 · `--h-row` 36. Type `--fs-kicker` 10 · `--fs-meta` 11 · `--fs-row` 12.5 · `--fs-ctl` 13 · `--fs-read` 14 · `--fs-title` 16. Nothing under 10 px except the named fixed-fit sites that are listed and reasoned in the allowlist (the Leaflet attribution, 9 px; the masthead light strip's `.wf-tick-times` went with the tick line in Fell F5c). |
| **C8 Enforcement** | The guard scans every `src` file for the old glyphs, text closes, sub-9 px sizes and off-token radii, against an allowlist that must match exactly (it fails when a count rises or falls) and shrinks each phase (U1 to U6). *Amended 2026-12-02 (`strip-back-plan.md`, SB3): the allowlist loses the Coming up range pills and the range-label and metres sizes (`css-font-9`) and the day-range bars (`css-radius-off-token`) with the markup that drew them. Amended again 2026-12-15 (SB4): the day range bars return, so those entries return with them (`css-font-9` 20, `css-radius-off-token` 18). Amended 2026-12-15 (Fell F1): the 9 px badges rise to 10 px, so `css-font-9` is 2 and `BrandLockup`'s `jsx-font-off-scale` entry goes with the masthead kicker. Amended 2026-12-16 (Fell F5c): the light strip's 9 px goes, so `css-font-9` is 1 (the Leaflet attribution) and `MastheadLight.jsx`'s `jsx-radius-off-token` entry goes with the file.* Rules: `class-font-mono`, `class-font-serif`, `class-uppercase` (Tailwind class tokens in class strings; prose that only says the word is never a hit), `css-text-transform-uppercase` and `css-font-mono-var` (CSS declarations; comments are not read), all with no allowlist entry (Fell F1), `close-glyph`, `close-text`, `close-label`, `disclosure-glyph`, `arrow-go`, `css-font-under-9`, `css-radius-off-token`, `css-pointer-coarse`, plus from U5 `jsx-font-off-scale` (a `text-[Npx]` under 18 px: use `text-kicker`/`meta`/`row`/`ctl`/`read`/`title`), `jsx-radius-off-token` (a `rounded-[Npx]`: use `rounded-badge`/`ctl`/`panel`), `jsx-inline-size` (a literal inline `fontSize` or `borderRadius` off the scale) `css-font-off-scale` (a stylesheet px size under 18 off the scale, `var(--x, Npx)` fallbacks included) and, from U6, `jsx-radius-named-off-scale` and `css-radius-named-off-scale` (Tailwind's 2 px `rounded-xs`, for drawn data marks only, and `rounded-3xl`/`4xl`, in JSX and in `@apply`). From U6 Tailwind's own names sit on the scale: `text-xs` 12.5 px, `rounded-md`/`rounded-lg` 9 px, `rounded-xl`/`rounded-2xl` 12 px. The Tailwind rules also catch `rem`/`em` sizes, `text-[length:…]` and both branches of a ternary in an inline style. `css-font-9` lists every 9 px stylesheet size with a reason: 9 px is only for fixed-fit sites that cannot take 10 (the Leaflet attribution and the masthead light strip, which F5 rebuilds; formerly also the uppercase mono badges and the Coming up range pills; the spread histogram counts left with SB1, 2026-12-02, which also took the legend's `poor → worth it` arrow, so `arrow-go` has no `WindowFirstHeatStrip.jsx` entry and `css-radius-off-token` lost the `.wf-hc-hist` bars). Every entry left is principled (U6 emptied the `U6:` ones). *Amended 2026-12-16 (Fell F2c): two colour rules join, `colour-literal` (a hex, `rgb()`/`hsl()`/`oklch()`-style function or named colour in a `src` JS string, template, JSX attribute or stylesheet, where a digit-only `#000` counts in a colour position and anywhere in CSS, and a `var(--x, #fff)` fallback counts; a `--color-*` declaration outside the `@theme` and `@theme static` blocks counts too) and `tw-palette-colour` (a Tailwind default-palette utility such as `text-gray-900`, `bg-red-500/10` or `bg-white`, in JSX or after `@apply`). Colour comes from a token, a `color-mix()` of tokens or `var(--color-*)`; `transparent`, `currentColor` and `inherit` are allowed. Canvas and Leaflet colours live in one module, `utils/palette.js`, which is the one fixed whole-file exemption. The rules share the exact-count allowlist: the Met Office warning colours in `utils/warnings.js`, the `heatFieldKernel.js` alpha mask (F-series labels rank after the U series). Amended 2026-12-16 (Fell F3a): `CURRENT_PHASE` is F3 and the `scoreRamp.js` entry is gone, because the ramp's eight dark stops (`STOPS_DARK`) now live in `utils/palette.js`; the Settings dialog loses its Map colours section (one ramp, no per-reader scale). Amended 2026-12-16 (Fell F4b, the light theme): every colour token has a light value in ONE unlayered `:root[data-theme="light"]` block after `@theme static`, except the named invariants (`go`, `go-ink`, `shade`, the aurora plate and ramp stops) and the aliases, which follow their targets (`lightTokens.test.js`). Two scoped `[data-theme]` blocks are the only other places a stylesheet may name the theme: the aurora banner and the Coming up aurora lane stay dark on a light page, and so does the map pane while an aurora window is on screen (`data-map-surface="night"`); the guard rules `light-block-content` and `data-theme-selector` (no allowlist entry) enforce it. Appearance (Follow system, Dark, Light) is a per-device setting at the head of Settings.* |

## 4. Space budget (phone, 390 × 844)
| Band | Height | Rule |
|---|---|---|
| Masthead | ≤ 52 px | brand, today's sunrise and sunset stacked, ⌕ Find, ☰ (Fell F5c; the stacked pair is a disclosure that opens all four times, and "Times for another place ›" opens Find). |
| Lens, full | ≈ 70 px | sticky; two chip rows, and nothing under them unless a plan-level verdict or an override mark (`today only`, `Pro`, `Back to …`) is showing, which takes a line. The `?` ends the Rated row. *Amended 2026-12-02 (owner), `strip-back-plan.md`: the count line (`6 spots · 4 windows`) is deleted.* |
| Lens, past This week | 0 px | not drawn once This week has scrolled away (§6.6, amended 2026-11-25). |
| This week heading | ≈ 28 px | carries the week's best (§6.3). |
| Your places | ≈ 34 px | one line, scrolls sideways; absent for a reader with nothing bookmarked (the hint replaces it once). |
| A quiet day | ≈ 34 px | folded (§6.5). |
| Sky row on a card (SK2) | 20 px (+4 px grid gap) per card | `[symbol] Clear · 9 in 10` under the verdict row, reserved on every live card while any card in the strip has a sky. Measured at 390 x 844 (headless Chromium, after the layout fixes): a phone day row grows 24 px (card 328 to 352 px) and at 320 the same 24 px (303 to 327). The share is dropped on cards under 155 px, so it is not shown on a phone; the sky word never is. |
| Gone note (SB1) | ≈ 20 px, in the sunrise cell only | `Sunrise 07:58 · gone`: one line of text with no border and no reserved height, in the cell of this morning's passed sunrise (the day's sunset card sets the row). The time is the shell's `light.sunrise`, verbatim, and only at home; away, or with no light, `Sunrise · gone`. Replaces the dashed `this morning has gone` box (about 110 px on a phone). |
| Further ahead bar with its chips (SB3) | desktop: one line, 42 px; **phone: 69 px at 390 and 320 (the heading's line plus a 34 px chip line)** | The filter chips sit in the sticky section bar right of the heading, without counts, in a `role="group"` labelled "Filter Further ahead by topic". On a phone the bar wraps: the heading takes line one, and the chip row (a sideways scroller, `--h-chip` tall, with block padding for the focus ring) takes line two with the topics `?` after it. The bar is sticky, so the extra line is read from the screen on every scroll: `useLensReserve` measures the bar and rows reserve against its measured height. It replaces the chip row and the Open all row that sat in the list under the heading, so the list starts higher than before. Measured at 390 x 800 and 320 x 800 (headless Chromium), the page does not scroll sideways. |
| Clear line (SK2) | 54.5 px at 390 (3 lines of 12.5 px in the half-width card), 72 px at 320, 37 px in the 800 px four-column strip | only on a rated Poor card whose places are clear and dry, directly under the Best row, ahead of the reserved topics row; the card pair in that row grows with it. Measured at 390 x 844: the Poor card is 410.5 px against 328 px without sky row and line (320: 403 against 303). |
| **Targets** | — | the first day starts ≤ 220 px down. With two or more quiet days, the whole week fits the first screen. (Prototype measurement: 217 px; 4 of 4 days; week 541 px, against 258 px; 3 of 4; 719 px today.) |

A new element must state its height and what it displaces, and must fit this table.

## 5. The screen, top to bottom
1. **Masthead:** brand · today's light · ⌕ Find (⌘K) · Ask (`/`, desktop field / phone as today) · ☰ (Operations for admin, Settings, Guide, "Plan from home again" while away, Sign out). Fell F5c: **desktop and tablet** show "Today" (a non-interactive label), `Sunrise 08:22` and `Sunset 15:39` (no blue-hour hints: at the real desktop row, about 1036px, Find and a full 260px Ask field leave no room for them; the blue times are the phone popover's and the map header's), then Find and Ask as fields in the same row; the away origin is named by the caption ("Today at Keswick") and undone from the ☰ menu. **Phone:** sunrise over sunset, stacked, between the wordmark and ⌕ Find. With no postcode: "Set a postcode to see sunrise and sunset" (phone "Set a postcode"), a button into settings. There is no tick line, origin chip or ⌂ button.
2. **Lens** (sticky): Drive · Rated, and a plan-level verdict line only while there is one. *Amended 2026-12-02 (owner), `strip-back-plan.md`: no count.*
3. **This week** heading: `This week — Fri 27 sunrise, Crimdon Beach 4★ →` · `Further ahead ↓` with the watched count.
4. **Your places:** one line of chips, places and areas only.
5. **The days:** four day columns (one column on a phone). Each day has its lanes (warnings first, then watched dates, then topics) and its sunrise and sunset cards, or a folded quiet line. **A card shows** (*amended 2026-12-02, owner, `strip-back-plan.md` SB1*): the event tag and thumbnail, the time with the verdict word and the star mean, the sky row, and the place line (the best place with its sky symbol and tide glyph, or `Nearest: <region>, beyond 45 min`); plus, where they apply, the blanked-reason note, warnings, clocked topics, the clear line and the pick marks. The `within 45m` scope, the Spread histogram and `N/M rated`, the best place's star chip, `· N rated` and the `N on tide` chip live one level down, in the map view the card opens. **The key is reference material, not furniture:** the colour ramp, `later days look hazier`, `not rated yet`, `stood down` and `no places`, and the forecast's age (`Last forecast run 6h ago`), sit behind the This week `?` (`reading-the-forecast#fixed`), not under the cards.
6. **Further ahead:** *(amended 2026-12-02, owner, `strip-back-plan.md` SB3)* the sticky bar holds the heading and, right of it, the filter chips (All · Coastal · Night sky · Sun & moon · Air & dust; no counts; a chip with nothing behind it is not drawn; the choice is remembered), then **one chronological list** of one-line rows under a month rule each, 90 days. A row is `date · name · tags · metric ⌄` and the whole row is the button; every row starts closed except the ones the reader watches, which show a bookmark mark and start open. There is no Watching group, no Open all and no stats lines. An opened row shows, in order: `in N days` and one or two sentences, the facts block (on a tide run the tide sparkline first, whose label carries the range and `+1.9 vs avg`, then every served fact joined with ` · `; the line leads with `+1.9 m vs avg` only where no sparkline can draw, never both), the coincidence lines, *(SB5, 2026-12-15:)* on a tide run the threshold line (`The other 4 runs in this window ranged 3.6–4.3 m.`, served as `threshold`, muted mono), the day strip with its peak and one short caption (*SB4, 2026-12-15:* on a tide run each day again carries its `top N%` pill, range bar and metres label, with the dashed AVG line and the `AVG / range` axis), the action door, and Watch this date (only here). A watch the served feed no longer names is a muted one-line row in its date's month with Stop watching. Watched and unlisted rows show under every filter.
7. **The map view:** a full-screen overlay on a phone, near-full (inset about 18 px) on desktop. Opened from any card, lane, chip, Find result or link.

## 6. Changes from v2.42.0
Each D below is one change. Files are starting points; the planner confirms them in the code.

### 6.1 D1: a separate mark for "yours" (first, small)
- Replace `★` as the favourite/watch mark everywhere: `YourPlacesRow` (the `★ Your places` heading and chips), `shared/FavouriteToggle`, `WatchDateControl`, map markers' favourite badge, spot cards, `RegionsJump` / region tiles (`★ My places` → bookmark mark, `My places`), Find's resting group, the watched lane and Coming up / Further ahead entries.
- Toggle labels: **Bookmark / Bookmarked** (places, areas) and **Watch this date / Watching** (dates).
- Ratings keep `★`. Ask copy that says "★" for favourites changes too (the prompt line and any UI strings).

### 6.2 D2: places and watched dates separate
- **Your places** = places and areas only. Order: best rating first (then drive time); quiet ones ("nothing above 2★", "not rated yet") last and muted. One line per chip: `[mark] Crimdon Beach · Fri sunrise 4★`.
- **Watched dates leave Your places.** Delete the watched-chip path (`buildWatchedChips` in `utils/watchedDates.js` and its rendering, plus the sibling ✕ buttons in `YourPlacesRow`), with their tests.
- ~~**Watching** = a group pinned at the top of **Further ahead**~~ **Superseded 2026-12-02, `strip-back-plan.md` (SB3).** There is no Watching group. A watched entry stays in its own month in the one chronological list, marked with the bookmark mark (the row's accessible name says "watching,") and open by default; every other row starts closed. Unwatching leaves the panel open (the row's current open state is stored as the reader's own press first, so focus never falls). A watch the served feed no longer names is a muted one-line row in its date's month (`<date> · <title> · no longer listed`) with `Stop watching <title>`; after it, focus goes to the next row, else the section heading. Watched and unlisted rows show under every filter. (Earlier text: the group carried the month rules of `watching-month-rules-plan.md`, which goes with it.)
- **Once a watched date is inside the forecast,** it is its day's lane in This week, with the mark and the plan: `[mark] King tide · 4.6 m` / `sunrise 07:54 · best Crimdon Beach 4★ · tide on the light →`. That opens the map view on that window (served fields only, as `watchedDates.js` does today).
- **The jump button:** `Further ahead ↓` shows the watched count (and the NEW badge rules as today).

### 6.3 D3: the week's best in the heading
- `This week — <window>, <spot> <n>★ →` (the window's own name from the day-names formatter: "Tonight sunset", "Tomorrow sunrise", "Thu 17 sunset"; the words "best this week" are in the screen-reader text only), from the served Best bet (no derivation); it opens that map view. With no Best bet: `This week` alone. Lite: the Best bet as Lite already sees it.
- Delete the separate **"The days ahead"** heading (`WindowFirstHeatStrip` `wf-hstrip-k`) and the `· forecast` suffix. The help `?` that sat on it moves next to the This week heading.

### 6.4 D4: the map view header carries the light; the motion
- **Header:** ‹ · `SUNRISE Fri 27 · 07:54 GO` · `best 4★ <place> within 45 min · blue 07:11 · golden 07:54–08:36` (the best place within reach, named, the Plan card's own Best line; `within …` only with a measured drive and a finite tier; "no clear pick" where none is named; a selected place's light is named `at <place>` before the blue fact) · › · ✕. Use served light times for that day (the same `GET /api/user/settings/light` the masthead's `MastheadToday` reads), never a client calculation.
- **Masthead light times (Fell F5c):** today's sunrise and sunset in the masthead at every width (phone: stacked, with a non-modal popover holding the four times; desktop: a labelled strip of sunrise and sunset only). Home's, or the away origin's while away; an away origin with no light shows its label alone, never home's times.
- **Motion:** the card's thumbnail grows into the overlay (about 230 ms, ease-out), then the live map cross-fades in. Closing reverses it (about 180 ms) onto the card that opened it, and focus returns to that card. Use the View Transitions API where available; elsewhere, no animation. **Never animate the live Leaflet map. Never animate ‹ › stepping or a link-opened view.** Under reduced motion it's a 100–120 ms fade.

### 6.5 D5: quiet days fold
- A day whose sunrise **and** sunset are both ≤ 2★ (served ratings), with **no** warning and **no** watched-date lane, folds to one line: `Wed 25 · nothing above 2★ ▸` (a button, `aria-expanded`). Opening it shows the day as normal for the session.
- Topic lanes on a quiet day (mist, snow) still show **inside** the folded line as a count (`· 1 topic`) so nothing is hidden silently. An unscored window never counts as quiet.

### 6.6 D6: the lens belongs to This week
- **Amended 2026-11-25 (owner):** the lens gates only This week (the cards, the heatmap and the count), so once the reader scrolls past This week's last day it is **not drawn** at all, rather than collapsing to one line. It comes back as soon as This week does. No animation; the page doesn't jump. Widths, focus and the verdict exception: `docs/engineering/lens-this-week-only-plan.md`.
- *As first specified and built in P4 (superseded):* a one-line collapse `Drive 45 min · any rating · 6 spots · 4 windows ▾` that opened in place, on phones only.

### 6.7 D7: remove repetition
- **Amended 2026-12-02 (owner), `strip-back-plan.md` SB2: the lens count is deleted (`CountText`, `formatLensCount` and the shell props only it read); the readout draws only a plan-level verdict, and a phone's `?` and override marks move into the chip rows. Per window, the map's counts footer says `N of M shown`.** *Superseded text:* The lens summary becomes the count (`6 spots · 4 windows`). Delete the reach/default/rating words that repeat the buttons (`formatLensReadout` parts) and their tests; keep "weekday default" only as the drive button's own title/tooltip if it's still needed. Amended 2026-11-24 (owner): the count names the windows it spans, and 'within reach' when the drive tier hid some, because cards across windows count one place more than once.

### 6.8 D8: the empty state teaches
- A Pro reader with nothing bookmarked or watched sees, once, in place of Your places: `[mark] Bookmark places and watch dates to build your plan.` with ✕. It's gone after the first save or a dismissal (per reader, stored with their settings). Lite sees the same line with the `Pro` pill and the upsell.

## 7. What goes (ruthless, per change)
- **D1:** every `★`-as-favourite string and glyph, and the test assertions on them.
- **D2:** `buildWatchedChips` and the watched-chip rendering and ✕ siblings in `YourPlacesRow`, their CSS and tests. Any Your places sort or label code that only existed for mixing dates with places.
- **D3:** the "The days ahead" `h2` and its CSS (`wf-hstrip-k` if unused elsewhere), and the `· forecast` suffix.
- **D4:** the phone masthead's light-time row and its CSS (superseded by Fell F5c: the tick line, its time row, `MastheadLight`, the gradient `stops` field and the golden/rule colours are deleted).
- **D7:** the lens readout's redundant clauses and their formatter branches.
- After each PR, re-run the import-graph orphan check and grep, and keep deleting until clean. **Never lower `vite.config.js` coverage thresholds.**

## 8. Guides and landing (part of every PR that changes what a reader sees)
- **`planning.html`, `this-week.html` and `further-ahead.html`** (the screen guide, split in landing-guide-plan G1: the overview, the This week sections `#this-week` to `#bestbet` and the Further ahead sections `#further-ahead` to `#watch-a-date`; `guide/moved.js` holds the map of moved ids): the bookmark mark and its words (D1), Your places vs Watching (D2), the best in the heading (D3), the map header's light times and the motion (D4, in a sentence), quiet days (D5), the collapsing lens (D6), the empty hint (D8). Update its screenshots.
- **`your-places.html`:** the bookmark, places only; watched dates live in Further ahead and move into This week.
- **`map.html`:** the header with the window's blue and golden hour.
- **`finding-places.html`:** Find's resting group uses the bookmark.
- **`ask-photocast.html`:** "your places" wording, if it shows ★.
- **Landing:** the pricing list and FAQ say "Bookmark places and watch dates".
- Grep every guide and landing page for `★` used as "yours", "The days ahead" and "Your places" next to dates, and fix each hit. Update `guide.js` and `guideSections.test.js` if section ids change.

## 9. Phases (one PR each, in order)
1. **P1, D1 + D7:** the bookmark mark and the trimmed lens summary. Small and visible.
2. **P2, D2:** places vs watching, with Watching built from the shared entry cards and the watched lane's plan.
3. **P3, D3 + D5 + D8:** the best in the heading, quiet days and the empty hint.
4. **P4, D4 (header and light) + D6:** the map header's light, the masthead light on phones only, and the collapsing lens.
5. **P5, D4 motion:** card → map view and back.

Each PR includes its own guide changes (§8), its deletions (§7) and the reference doc updates (`plan-tab.md`, `map-tab.md`).

## 10. Acceptance (phone, 390 × 844, real data)
- No `★` anywhere means "yours". Bookmarks and watches show the bookmark mark, and every toggle's accessible name says Bookmark or Watch.
- Your places holds only places and areas, best first, quiet ones last. Watched dates appear only as a marked row in Further ahead's month list or as a lane on their day.
- *(SB4, 2026-12-15, owner)* an opened tide-run row draws the per-day `top N%` pill, range bar, metres label, dashed AVG line and `AVG / range` axis, and the tide sparkline, as before SB3; everything else SB3 did stays.
- *(SB3)* Further ahead is one chronological list of one-line rows; only watched rows start open; there is no 0-count chip, no Open all and no stats lines; Watch this date appears only inside an opened row. A watched row stays in its month, marked, and unwatching keeps it open.
- The heading names the served Best bet, and pressing it opens that map view.
- On a week with two quiet days, all four days are on the first screen. The first day starts ≤ 220 px down.
- A quiet day with a warning or a watched date never folds.
- After scrolling past the week, the lens is gone and Further ahead's bar sits at the top; scrolling back brings the full lens, with no jump.
- The map view header shows that window's blue and golden times. The masthead carries today's sunrise and sunset at every width (Fell F5c).
- Card → map → close animates both ways with focus back on the card. Under reduced motion it fades. ‹ › never animates.
- Lint, tests (coverage floors unchanged), audit, build, the E2E smoke and a11y are all green. The orphan check is clean.
- The guides match the screen (grep checked).

## 11. References
- `One Screen Polish.html`: the switches for D1, D3–D8 and the space meter (recommended settings = this spec).
- `Places and Watching.html`: D2, with Watching built from the shared entry cards.
- `One Screen.html`: the overall screen and the map view as built.
- Code anchors: `YourPlacesRow.jsx`, `utils/watchedDates.js`, `WatchDateControl.jsx`, `FurtherAhead.jsx`, `WindowComingUpEntry.jsx`, `WindowFirstHeatStrip.jsx`, `WindowGlanceLanes.jsx`, `MastheadToday.jsx`, `MastheadFind.jsx`, `WindowFirstMapPane.jsx`, `shared/FavouriteToggle.jsx`, `map/RegionsJump.jsx`, `PlanSearch.jsx`.

## 12. Screenshots (`screenshots/`, from the prototypes at 2×)
The map in 06 and 08 is a stand-in drawing; the real view is today's map. Ratings and dates are illustrative.

| File | Shows |
|---|---|
| `01-phone-today.png` | v2.42.0 as it is: ★ for yours, full quiet days, two headings, a long lens summary, light times in the masthead. |
| `02-phone-spec.png` | This spec: the bookmark mark, the best in the heading, quiet days folded, `6 spots`. The whole week on one screen. |
| `03-phone-spec-scrolled-lens-collapsed.png` | D6 as first specified (superseded by D6 as amended 2026-11-25, §6.6: past the week the lens is not drawn): the one-line lens after scrolling past the week. |
| `04-phone-quiet-day-opened.png` | D5: a quiet day opened in place. |
| `05-phone-new-reader-hint.png` | D8: the one-time hint for a reader with nothing saved. |
| `06-phone-map-view-header-light.png` | D4: the map view header with that window's blue and golden hour. |
| `07-desktop-spec.png` / `09-desktop-today.png` | desktop after and before (today's light times stay in the desktop masthead, labelled "today"). |
| `08-desktop-map-view.png` | the near-full overlay with the light in its header. |
| `10-phone-watching-entry-open.png` | D2: a watched king tide opened in the Watching group, the same card and panel as in the month list. *(Superseded 2026-12-02, strip-back-plan.md SB3: there is no Watching group; a watched row stays in its month, marked and open.)* |
| `11-phone-places-only-and-watched-lane.png` | D2: Your places holds only places; the watched king tide is Friday's lane with the plan. (This prototype predates D3/D5/D7, so its heading and days are as today.) |
