# Claude Code prompt: Fell restyle

Paste everything below the line into Claude Code at the root of `gregochr/goldenhour`.

---

## Goal

Give PhotoCast a new visual identity, **Fell**, without changing how the app works. Keep every
screen's structure, flow, feature and the heat-map cards. Replace the colour, type and finish,
add a light theme, and make four small layout fixes. The design is in
`docs/design/fell-restyle/` (copy the bundle there first, in the first PR): `README.md` holds the
full token table and the agreed decisions, `Fell Screens.html` is the reference prototype (six
screens, dark and light), and `screenshots/` are the targets.

Chris is the only user. **No feature flags, no "old theme" fallback, no compatibility shims.**
When something is replaced, delete the old version: its code, CSS, tokens, fonts, tests that pin
it and docs that describe it. Leaving dead palette tokens or unused font packages behind counts
as unfinished.

## Ground rules (from CLAUDE.md; restated because this touches everything)

- Plan with Opus/Fable, build with Sonnet in a subagent worktree. One PR per phase below, in
  order; each goes through CI and the Codex 👍 gate before the next starts. Never push to `main`,
  never create tags.
- Phone-only behaviour stays phone-only (`useIsMobile`, ≤ 639 px). The browser layouts in this
  bundle are for ≥ 1024 px; between the two, use the phone layout unless the existing code
  already has a tablet rule.
- Controls follow `docs/engineering/screen-spec.md` §3; `controlsStandard.test.js` must keep
  passing. Update §3 where Fell changes a value (radii, type sizes), don't work around it.
- Met Office warnings: official level colours (`#FFE923` yellow, `#FF9900` amber, red as today)
  with black text, the attribution "Met Office Weather Warnings © Crown Copyright 2026" visible
  wherever a warning is, and **no warning geometry on the map**. These colours are never themed.
- Personal data never rides ETag-shared payloads. The new "Leave by" time depends on the user's
  home and drive times, so compute it client-side from data the client already has per user.
- WCAG AA: 4.5:1 for text, 3:1 for icons and focus rings, 44 px touch targets. Every pair in the
  README token table was measured; if you introduce a new pair, measure it in a test.

## Phase F1 — Type: Figtree, sentence case, no mono

1. Add `@fontsource/figtree` (latin 400, 500, 600, 700, 800) in `frontend/src/fonts.js`. Remove
   `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`, `@fontsource/newsreader` from
   `package.json`, the lockfile and `fonts.js`, and rewrite `fonts.js`'s header comment.
2. In `index.css` `@theme`: `--font-sans: 'Figtree', ui-sans-serif, system-ui, sans-serif, …`.
   Delete `--font-serif` and `--font-mono`.
3. Replace every `font-mono` (≈ 430 in JSX, ≈ 220 in CSS) and `font-serif` (≈ 30). Data
   (times, ratings, heights, counts) gets `tabular-nums`; labels become ordinary sans text.
4. Remove uppercase, letter-spaced kickers (≈ 75 `uppercase` in JSX, ≈ 75 in CSS, plus
   `tracking-*` on them). They become sentence-case text at weight 600, colour ink-2. Rewrite
   any literal ALL-CAPS strings ("BEST BET", "TIDE", "TONIGHT", "OTHER WINDOWS", "LAYERS", …) in
   sentence case.
5. Middots as separators between facts ("08:11 · 2°C · 6.9 mph") become separate spans with a
   gap, or a short labelled list where there are more than three facts (see the Further ahead
   detail in the prototype). Keep "·" only where it is part of real prose.
6. Headings: 800, −0.015em. Wordmark: "PhotoCast" in Figtree 800 (the serif lockup and the coral
   masthead kicker go; delete `--color-plex-coral` with it).
7. Add a guard test that fails on `font-mono`, `font-serif`, `uppercase`, and `text-transform:
   uppercase` anywhere under `frontend/src` (no allowlist).

## Phase F2 — Fell dark palette, named by role

1. Replace the "Kodachrome Field Guide" palette with Fell's dark tokens (README table). Name
   tokens by role, not by brand history: `bg`, `surface`, `chip`, `ink`, `ink-2`, `ink-3`, `on`,
   `on-ink`, `focus`, `accent`, `go`, `verdict-5/4/3`, `yours`, `tide`, `meteor`, `sun`, `sea`,
   `land`, `coast`. Codemod every `*-plex-*` class (≈ 1,900 in JSX) and CSS reference onto them;
   delete the old names. Collapse duplicates rather than mapping them one-to-one
   (`plex-gold` was ink; `plex-panel` and `plex-surface` were 4 RGB apart; the bone `rgba(242,
   231, 211, …)` family becomes ink / ink-2 / ink-3).
2. Hard-coded colours: ≈ 220 hex values in `index.css`, ≈ 100 in JS/JSX, 43 bone `rgba()`s. Each
   becomes a token or is deleted. Allowed literals: the Met Office level colours, and the heat
   ramp stops in `scoreRamp.js`. Add a guard test for raw hex/rgb outside the token block and
   those two places.
3. Channel colours that survive (NLC, snow, eclipse, aurora, the Runs/CI series, sky symbols)
   get re-picked to sit on slate at the same lightness as tide/meteor; measure them. Retire any
   channel token that no longer has a consumer.
4. Borders: Fell uses surface steps, not 1 px outlines, to separate cards from the page (radius
   16, no border in dark; a soft shadow in light). Delete border utilities that only existed to
   outline uniform cards. Keep borders that carry meaning (focus, the selected place, the
   best-window ring).
5. The best window of the week: 2 px `#F2A94B` ring plus glow (README), and an accent "Best this
   week" line above the event row. It is the only card that glows.

## Phase F3 — The heat ramp

`frontend/src/utils/scoreRamp.js` paints the field, thumbnails, markers and legend; the
temperature ramp (`STOPS_TEMP`) is the default.

1. Retune `STOPS_TEMP` to Fell: slate for 1–2★, a **dusty, non-warm 3★** (`#7F7C6C` region),
   amber at 4★ (`#EC9A3E`), coral at 5★ (`#FF6A5C`). Warmth must mean "go": nothing at or below
   3★ reads as amber. Keep the file's existing constraints and their tests (the 2.2 stop dark
   enough for marker labels at 4.5:1, a monotonic hot leg, the uneven spacing) and update the
   numbers and comments that describe the old blue-gold-red ramp.
2. Add a light-theme stop list (README light column) and select it with the theme, in the same
   module, so field, markers and legend can never disagree. Canvas painters repaint when the
   theme changes.
3. The verdict ramp (`STOPS_VERDICT`, a user setting): don't restyle it in this phase. In the
   F3 plan, ask Chris whether the setting still earns its place. If he says remove it, delete
   the mode switch, its setting, `STOPS_VERDICT` and their tests in the same PR.
4. Map legend: one bar, "Poor" to "Worth it", painted from the active ramp.

## Phase F4 — Light theme

1. Light tokens (README light column) under `:root[data-theme="light"]`, and under
   `@media (prefers-color-scheme: light)` for `:root:not([data-theme="dark"])`.
2. A Settings control, "Appearance": Follow system (default), Dark, Light. Stored per user like
   the other display settings, applied before first paint (no flash), and reflected in
   `<meta name="theme-color">`.
3. Map basemap: use the same provider's light variant in light mode; attribution unchanged.
4. Sky symbols, heat thumbnails, charts and the Runs/CI views must all pass AA in both themes.
   Delete comments that say "one dark scheme, so no light twin".

## Phase F5 — The four layout fixes

1. **Warnings as a chip.** On This week (phone day sections and the browser's day columns), the
   full-width yellow/amber bar becomes a small level chip ("Yellow" / "Amber", official colour,
   black text) followed by plain text in ink ("Warning of rain"), with the attribution caption
   below as today. Same height or less; the phone's first day must still start at or above
   220 px (it is 208 px in the prototype).
2. **Phone map top.** Keep: title ("Wednesday sunrise"), the verdict line ("Worth it",
   "Best: Coniston Old Man 5★"), find, close, the ‹ event › stepper, the warning row. Move blue
   hour, golden hour and the From Home selector into the stepper's existing pull-down. Move the
   Met Office attribution from its own line under the warning row into the map's credit corner,
   above "Tiles © Esri". The map gains about 70 px. Dock unchanged: Other windows, Tide, Ask,
   Layers.
3. **Map place panel (browser, and the phone sheet's equivalent).** The panel ends in one primary
   button: **"Leave by HH:MM"**, with a sub-line "1 h 48 drive, there for blue hour at 07:43",
   which opens directions to the place. Leave-by = the start of what the place is rated for
   (blue hour if that's the window, otherwise golden hour/sunrise) minus the drive time, rounded
   down to 5 minutes; when no drive time is known, the button says "Directions". "Show in This
   week" stays as a quiet secondary. Delete "Zoom to it". The map has one toolbar (Regions,
   List, Filters) and one legend; anything else that floats over the map today moves into the
   panel or the stepper's pull-down. Don't delete a feature in the process; if one has no
   obvious home, list it in the PR and ask Chris.
4. **Further ahead over 90 days.**
   - Phone: a month bar under the intro ("Dec 3", "Jan 4", "Feb 3", "Mar 2": month and count),
     pinned while the list scrolls; tapping a month scrolls to it. Rows expand in place as
     today.
   - Browser (≥ 1024 px): a list on the left (≈ 560 px) with the same month bar and compact
     single-line rows (icon, title, date, figure), and the selected date's full detail in a
     panel on the right. The first row worth acting on is selected on arrival. No multi-column
     month grid.
   - Each kind of date gets its own icon and channel colour (sun, meteors, moon for dark-sky
     windows, tide) in a 32 px tinted tile. Delete the coloured left-edge rule.
   - Facts in an open row are a short labelled list (When, Range, Sunrise, Sunset), not a
     dotted run. "Watch this date" stays.

5. **Today's light stays in the header.** Chris uses the header strip (today's blue and golden
   times) as his quick "when is sunrise and sunset". Keep it, restyled:
   - Browser: after the wordmark, "Today", then a sunrise icon with "Blue 07:38  Golden 08:22"
     and a sunset icon with "Golden 15:39  Blue 16:24". Times in ink, tabular; the words
     "Blue" and "Golden" in their own colours (dark `#8DB4FF` / `#F2A94B`, light `#2A5BB8` /
     `#9A5208`). No uppercase, no middots.
   - Phone: two stacked lines between the wordmark and Find, sunrise icon + morning golden time
     over sunset icon + evening golden time (13 px, 700). It must not add height: the first day
     still starts at or above 220 px. The full four times are one tap away (the existing
     behaviour of that strip, if it has one; otherwise it opens today in the map).
   - Same data source as the strip today; delete the old strip's markup and CSS.

## Phase F6 — Guide, landing page, docs

1. **Landing page** (`landing/photocast.css`, `home.css`, the HTML pages): same tokens, same
   Figtree, sentence case. Delete the mono eyebrows/labels and the serif display. Regenerate
   `map-phone.webp`, `field-*.webp` and `shot-ahead.webp` from the restyled app.
2. **User guide**: regenerate every shot with `frontend/scripts/guide-shots/` (dark, the default),
   plus one light pair (This week phone, map phone) for a new short "Light and dark" section in
   Getting started. Update the text for: the Appearance setting, warning chips, the phone map's
   pull-down now holding blue/golden hour and From Home, the "Leave by" button, and Further
   ahead's 90 days and month bar. Remove any text describing what was deleted.
3. **Docs**: update `screen-spec.md` (palette, type, radii, §3 controls) to Fell. Delete or
   mark superseded any living spec that only describes the Kodachrome palette or Plex/Newsreader
   type. Historical design handoffs under `docs/design/` stay as history.
4. A `changelog.d` entry per phase, in the repo's format.

## Done means

- Phone 390 × 844 and browser 1440 × 900 screenshots of This week, the map with a place open,
  the phone map and Further ahead, in dark and light, match `docs/design/fell-restyle/screenshots`
  in colour, type and layout (data will differ). Attach them to each PR.
- Phone: first day starts at or above 220 px. Browser 1440 × 900: four day columns with sunrise
  and sunset visible without scrolling; Further ahead's list fits without scrolling for a
  typical 90 days.
- The a11y suite (`playwright.a11y.config.js`) passes in both themes; `controlsStandard.test.js`
  passes; the new guard tests (no mono/serif/uppercase, no stray colours) pass.
- `git grep -i "plex\|newsreader\|kodachrome" frontend/src landing` returns nothing.
- Nothing left behind: no unused tokens, fonts, packages, CSS rules, tests or doc sections from
  the old identity.
