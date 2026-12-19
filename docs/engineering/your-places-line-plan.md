# Your places as one line above This week — plan

Owner decision, 2026-12-19 (handoff `your-places-apart-handoff.zip`: `PROMPT.md`, `mock.html`, before/after screens). Repo
state: main @ d67793f. One PR. Reviewed by four lenses (layout and scroll, accessibility and guards, tests, docs and
screenshots); their findings are folded in below.

## Why

Your places sat between This week's heading and its day columns, as boxed pills. With three bookmarks and three day columns
the pills took the columns' width and rhythm, and the first pill even read "Tomorrow sunrise" over the Tomorrow column. So the
row read as "this place, this day". It is independent of the plan, and the layout must stop implying otherwise.

## Decisions

### P1 — Where it sits
`<YourPlacesRow>` (and the one-time hint, which takes its place) renders as a **sibling immediately before
`<section id="wf-this-week">`**, inside `wf-body`, not inside the section: inside, it would stay under the section's
`aria-labelledby="This week"`, the tie the owner wants gone. Checked unaffected: `useLensPastWeek` (observes the section),
the lens sentinel, the sticky `.wf-sec-bar`, the dimmed and inert states, `useInViewOnce`, the hint ✕ focus
(`preventScroll`), `lens-collapse.spec.js`, `further-ahead.spec.js`.

- **Back to This week.** `focusSectionHeading` (`utils/screenSections.js:28`) scrolls the heading's `section` to the top;
  `goToPlan` (`WindowFirstShell.jsx` ~687) uses it, so the reader would land with Your places scrolled away behind the lens.
  `goToPlan` scrolls `[data-testid="your-places"]` (or the hint) into place when it is present, else the section as now, and
  still focuses the This week heading. Give the strip `scroll-margin-top: calc(var(--safe-t) + var(--wf-bar-h, …) )` with the
  same fallback the `.wf-sec` rule uses. Test it.
- **Spacing.** `.wf-sec > .wf-yp { margin: 0 }` no longer matches, and `.wf-fav-section { margin: 0 0 10px }` plus
  `.wf-body`'s 10px gap would put 20px under the strip. Replace with `.wf-body > .wf-yp { margin: 0 }` (the strip and the
  hint). Pin the strip-to-bar spacing in E2E.
- **Gutter.** `.wf-sec-bar` has 0 inline padding; the gutter is `.wf-body`'s. The strip has **0 inline padding** too and
  inherits the gutter (do not add `--wf-gutter` again).
- **Scroll margin.** `.wf-yp :is(button, a, [tabindex])` reserves `--wf-lens-reserve` (lens + This week bar); outside the
  section the bar is never stuck above it. Use `var(--safe-t) + var(--wf-bar-h, …) + 2px` and rewrite the comment above it.
- **Rule under it.** `section.wf-yp { border-bottom: 1px solid var(--color-line); padding-bottom: … }`, scoped to
  `section.wf-yp` so the hint panel (`div.wf-fav-section.wf-yp`) gets neither the rule nor the grid. The hint has no rule.

### P2 — One line of text
`section.wf-yp` is a grid: `grid-template-columns: auto minmax(0,1fr); column-gap: 16px; align-items: baseline`. Column 1 is
the label; column 2 is `ul.wf-yp-row` (`display:flex; flex-wrap:wrap; column-gap: 26px; row-gap` per P3). A wrapped line
hangs under the first place, never under the label. The two notes (`your-places-areas-pending`, `your-places-offplan`) sit in
column 2 (`grid-column: 2`; on a phone, the one column).
- **Long names (WCAG 1.4.10).** From 640px a `li` is `max-width: 100%`; the name and its status may wrap between words, but
  the status itself is `white-space: nowrap` (so "nothing above 2★" never splits). No sideways overflow at 640px with a long
  name, or on a desktop at 200% zoom.
- **The label** is an **`h2`** now (it heads a sibling of This week, and an `h3` before This week's `h2` breaks the heading
  outline). Same class `wf-fav-section-h`, same look (`--fs-meta`, ink-2, 600, the mark + "Your places"); give it
  `margin: 0`. It is **visible on a phone**: delete the `sr-only` override.

### P3 — Each place stays a `<button>`, as text (owner chose 28px targets, 2026-12-19)
- No border, background, radius, `min-height: 34px` or `max-width: 300px`; no per-place `BookmarkMark` (the label carries it).
  `data-testid="your-places-chip"` stays.
- Name: `--fs-ctl`, 600, `--color-ink` for **every** place. Delete `.wf-yp-chip.wf-yp-quiet .wf-yp-name` (500, ink-2) and the
  quiet dashed border. Status (`.wf-yp-detail`): `--fs-row`, `--color-ink-2`; quiet `--color-ink-3` (keep `data-quiet` and the
  `wf-yp-quiet` class on the button for the status colour; the name's class list is the same for quiet and rated).
- **Target size, every width:** each button is `min-height: 28px` (`display:inline-flex; align-items: baseline` or block
  padding to reach 28px; no negative margins), and the list's `row-gap` is ≥ 0 such that lines are about 28px apart and
  **no two targets overlap**. This meets WCAG 2.2 SC 2.5.8 (24px) without the overlap a 44px padded target would cause. It is a
  named exception to §3 C1/C4's 34/44px control heights: write it into `screen-spec.md` §3 (C4, "a Your places entry is a
  text button, 28px tall, no box; owner, 2026-12-19") so the standard and the screen agree. **No `@media (pointer: coarse)`
  block** (the guard allows exactly one, and "phone" means `max-width: 639px`).
- Hover: a 1px underline on the name in `--color-ink-3` (`text-decoration` with `text-decoration-color`, or a bottom border
  on the name span). Focus: the existing `--color-focus` 2px outline with `outline-offset: 2px`.
- The `sr-only` comma between name and status stays. `press()` is unchanged.

### P4 — Phone (< 640px)
- The grid becomes one column, `row-gap: 6px`: label line, then the list.
- `li` is `white-space: normal` (a long name and its status wrap within one place); the list wraps onto as many lines as it
  needs.
- **Delete** the sideways scroller: the `overflow-x`, `scrollbar-width`, padding and `scroll-snap` rules, `.wf-yp-item`'s
  `scroll-snap-align`, the `data-fade` mask and its `:focus-within` rule, the phone `position: relative` (it existed only
  because the scroller clipped the `sr-only` comma; with nothing scrolling, the comma sits inside the wrapped box: the E2E
  360/375/390 width checks stay and prove it), and the `sr-only` heading override. In `YourPlacesRow.jsx`: `listRef`,
  `touched`, `orderKey` and its layout effect, the gesture-listener effect, and the `useScrollEndFade` / `useIsMobile`
  imports. Delete `hooks/useScrollEndFade.js` and `test/useScrollEndFade.test.jsx` (no other importer), and the comment
  mentioning it in `index.css`.
- **Height budget.** Label line (~16px) + 6px + ~28px per place + the rule. Three places ≈ 110px against the old ≈ 34px, so
  for a reader with bookmarks the first day starts lower. The owner's phone mock puts the label on its own line, so this is
  accepted: amend `screen-spec.md` §4's Your places row and the Targets note to say the 220px first-day target assumes no
  bookmarks (state the measured height at 390 with three places). `this-week-fell.spec.js` seeds no bookmarks; keep it green.

### P5 — Order unchanged
`orderRows`, `QUIET_BELOW = 3`, insertion order until the figures are in. The re-snap reset effect goes with the scroller.

### P6 — Copy in code
- The component's Javadoc (one line of text above This week, wraps, never scrolls sideways, the 28px targets).
- The F4/D15 comment in `WindowFirstShell.jsx`: why it sits above ("independent of the plan; under the heading it read as tied
  to the days").
- `PLACES_HINT_UPSELL_BODY` (`YourPlacesRow.jsx`) and `FAVOURITES_UPSELL_BODY` (`shared/FavouriteToggle.jsx:13`): "Places get
  a row of their own at the top of This week" becomes "Places get a line of their own above This week".
- `index.css` section comment for Your places.

### P7 — Spec and reference docs
- `screen-spec.md`: §3 "Yours" (~26) and "Day names" (~36, "the Your places chips" → "the Your places entries"); §3 C4 exception
  (P3); §4 row (~60): `Your places | label line + ~28 px per wrapped line (≈ 110 px with three places at 390) | above This week's
  heading, ruled off; wraps, hanging under the first place; never scrolls sideways; absent for a reader with nothing
  bookmarked (the hint replaces it once)`, and the Targets caveat; §5 order: 3 **Your places** ("one line of text above This
  week, places and areas only, best first; independent of the plan"), 4 This week heading, then the rest; ~89 "One line per
  chip" → "One entry per place: name, then status". Leave the historical D-lines that record the old design.
- `reference/plan-tab.md` ~163, ~252-254 (Your places is no longer inside the `this-week` section), ~262;
  `reference/roles-and-gating.md` ~43; `reference/map-tab.md` ~281 ("a Your places chip" → "a place in Your places").
- Historical plans (`one-screen-plan.md`, `screen-spec-plan.md`) are records: leave them.

### P8 — Public guide and landing (read `website-editorial-guide.md` first; change only what is now untrue, plus the owner's own wording below)
- `landing/guide/your-places.html`: :32 ("in the Your places row at the top of This week" → "in Your places above This week"),
  :47 (the owner's paragraph, verbatim from the handoff: "**The Your places line.** One line of text above This week, separate
  from the plan: …", keeping the paragraph's tail), :49 alt, :73 ("at the top of This week" → "above This week").
- `landing/guide/this-week.html`: the owner renames "Your places row" to "Your places line" (:7 meta, :34 TOC, :39 "Above the
  This week heading sits your Your places line", :41 heading, :46 caption "The Your places line: places only, best first, the
  quiet ones last." and alt); :42-44 (chips, "scrolls sideways", "snaps from chip to chip", "A chip's figures"); :63 and :64
  alt/captions (order and marks); :83 "a Your places chip". The section id `#your-places` stays (`guide/moved.js` untouched).
- `map.html` :38 and :39, `getting-started.html` :60 ("a Your places chip" → "a place in Your places"), `planning.html` :43 alt,
  `faq.html` :145 ("a Your places row at the top of This week" → "a Your places line above This week").

### P9 — Screenshots (retake with `scripts/guide-shots/capture.mjs`; recipe in its header; `cwebp` from apt `webp`)
- `your-places-row`: re-crop (`shots.mjs` ~61-65) to the strip, which now sits above the This week bar; re-measure, and if the
  aspect changes update `width`/`height` in `this-week.html` :46 and `your-places.html` :49.
- `this-week-days` (`shots.mjs` ~130): its crop starts at the heading, so start it at the strip; update `width`/`height` at
  `this-week.html` :64 if the size changes.
- `quiet-days` (~355-364): it shows the hint, so start the crop at the hint, or rewrite its alt and caption.
- `this-week-phone` (also the home page hero, `landing/index.html:50`; its alt there needs no change), `this-week-top`,
  `this-week-warning`, `menu`: retake. Look at every retaken image before committing.
- Record the retakes in `docs/engineering/landing-screenshots-to-replace.md` as that file's practice requires.

### P10 — Changelog
`changelog.d/20261219-your-places-line.md`, `### Changed — Your places moves above This week as one line`, the owner's text:
"Your places moves above This week as one line of text. Under the heading, the pills lined up with the day columns and looked
tied to particular days. They aren't, and now they don't look it. On a phone every place is visible without scrolling."

## Tests

**Rewrite**
- `yourPlacesCss.test.js`: check the new CSS text: the `section.wf-yp` grid, the flex-wrap list, the one-column phone grid,
  the 28px minimum, and that no `overflow-x`, `scroll-snap`, `data-fade` or heading `sr-only` override is left for `.wf-yp`.
- `FavouriteSurfaces.test.jsx`: delete the re-snap, `data-fade` and gesture cases (~389-432) and the `mockIsMobile` use if
  unneeded; invert ~312 (no bookmark mark inside a place; exactly one, in the `h2`); reword ~260, ~311-313; add: the name's
  class list is identical for quiet and rated places. ~508-513 and the hint ✕ focus case stay.
- `WindowFirstShellFind.test.jsx` ~869-879: the row is **not** inside `this-week`, and precedes the This week heading
  (`compareDocumentPosition`), and follows the lens. ~893-934 (a press opens the map, or the sheet when quiet) stay green.
- `goToPlan`: a test that the strip is scrolled into place when present.
- E2E `your-places-phone-width.spec.js`: invert ~35-36 (every place's right edge ≤ viewport width), delete ~43-46 (`data-fade`);
  keep the `innerWidth`/`scrollWidth`/Ask-bar checks; add `ul.scrollWidth === ul.clientWidth` and label bottom ≤ list top.
  It is a writer spec in the `roles-write` project: keep it there.

**Add**
1. DOM order: the row before the This week heading, outside `this-week` (unit, above).
2. E2E: every name has the same computed `font-weight`, quiet or not.
3. E2E: a quiet status's computed colour equals `--color-ink-3`, a rated one's `--color-ink-2` (read the tokens off
   `getComputedStyle(document.documentElement)`).
4. E2E at 700px with **five** bookmarks, read-only: intercept `GET /api/user/settings/favourites` as `edge-states.spec.js`
   ~198-204 does, with five place ids taken from `/api/locations` (shape in `src/api/favouritesApi.js`). Assert the items span
   at least two distinct `top`s first, then that the first item of the second line has a left edge within 1px of the first
   item's. Also assert no two buttons' rects overlap, and each is ≥ 24px tall.
5. E2E at 390px: as in the rewrite above.
6. E2E at 640px with a long name (intercepted favourites/locations if needed): no sideways overflow.

**Keep green**: `this-week-phone-width.spec.js`, `edge-states.spec.js` (the hint), `roles-write.spec.js`,
`controlsStandard.test.js` (no new allowlist entry), `WindowFirstHeatStripLabelInName.test.jsx`, `tokenContrast.test.js`, the
guide tests (add one `toContain('above This week')` for the new wording), `this-week-fell.spec.js`.

## Gates
The frontend five, diff-cover 90%, the E2E smoke (`cd backend && ./mvnw -Plocal-dev -Dmaven.test.skip=true package`, then
`npm run build`, then `npm run test:e2e:smoke`), the a11y spec if it runs locally, `eslint --prune-suppressions` if the
`YourPlacesRow.jsx` suppressions stop firing (commit the pruned file; never re-suppress). Then an adversarial UI review of the
diff, and the retaken screenshots looked at.
