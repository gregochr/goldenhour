# UI controls standard (U1–U4)

**Owner request, 2026-11-28:** "Why do we have inconsistent Close artefacts? Please do an audit of the whole UI for
inconsistent controls and suggest some standards to be complied with." The handoff, with its audit (every site
and file at `e19bb2d`), the standard C1–C8 and the visual reference, is in `docs/design/ui-controls/`
(`README.md`, `UI Controls.html`, `screenshots/`). This plan is how it lands. Where this plan and the handoff
disagree, this plan records why (§9).

No feature flags. Each phase deletes the bespoke classes and glyphs it replaces and empties its entries from the
guard's allowlist. One PR per phase, in order, each branched from `main` after the previous one merged.

---

## 1. The standard in one screen (canonical text goes into `screen-spec.md` §3 "Controls" in U1)

| | Rule |
|---|---|
| **C1 Close** | One `shared/CloseButton`: drawn ✕ (14 px, stroke 1.6) on a 28 px square, radius 8, no border, `--surface-l` hover tint, gold focus ring; target ≥ 32 px fine, ≥ 44 px coarse (`::after`). Label `Close <surface>`, tooltip `Close (Esc)`. `size="s"` (22 px drawn, 12 px glyph, target ≥ 24 / 44 coarse) for notes, banners and toasts, labelled `Dismiss <what>`, tooltip = label. **A ✕ only closes.** Upsells keep "Not now"; forms and confirmations keep "Cancel". No text "Close" / "Close · Esc". |
| **C2 Header order** | `‹ Back to <where>` (only when stacked) · title · icon actions (bookmark, help) · ✕ last. Escape closes the topmost layer, unchanged. |
| **C3 Marks** | Chevron ⌄/⌃ expands in place (whole row is the button, `aria-expanded`), rotates 180° in 150 ms, none under reduced motion; tree rows › → ⌄ (−90° → 0°); bottom-docked panels that open upward show ⌃ closed / ⌄ open. Caret ▾ (8 px filled) opens a menu or popover. › goes to another view in PhotoCast; ↗ leaves PhotoCast (new tab); ‹ back; ↑/↓ table sort with `aria-sort`. No "Open"/"Details"/"Show" word beside a chevron. |
| **C4 Buttons** | primary (gold, ≤ 1 per surface), secondary (1 px `border-light`), quiet (text + hover tint). Height `--h-ctl` (34 fine / 44 coarse), radius `--r-ctl` 9. Pills (999) only for chips, filters, toggles, status, never actions. Operations' `btn-primary`/`btn-secondary` restyled onto the tokens. |
| **C5 Choice** | On/off: chip with `aria-pressed`. One of N: one segmented control (`.wf-seg`, radiogroup semantics). Checkboxes only in forms. |
| **C6 Help** | Always `GuideLink`, `size="default"` (24 px) or `size="compact"` (16 px drawn, 24 px target). A prop, never a parent override. After the thing it explains. |
| **C7 Tokens** | `--r-badge` 4 · `--r-ctl` 9 · `--r-panel` 12 · `--r-pill` 999 · 50% round icons. `--h-ctl` 34/44 · `--h-chip` 28 · `--h-row` 36. `--fs-kicker` 10 · `--fs-meta` 11 · `--fs-row` 12.5 · `--fs-ctl` 13 · `--fs-read` 14 · `--fs-title` 16. Nothing under 9 px; 9 only for uppercase mono badges. Mappings as the handoff's C7. |
| **C8 Enforcement** | `frontend/src/test/controlsStandard.test.js` (see §3). |

Phone rules stay where they exist for a reason (16 px inputs, 44 px targets). **Every "coarse" value in this plan
is written under `@media (max-width: 639px)`, never `(pointer: coarse)`** (review finding): the repo's 39
phone-target blocks and `useIsMobile` use the width query, and `pointer: coarse` is true on iPads and touch
laptops, which must stay provably unchanged. Wherever this plan or the handoff says "coarse" or "touch", read
"phone (≤ 639 px)". The guard fails on any new `pointer: coarse` block that paints (§3).

---

## 2. Primitives (U1)

### `components/shared/CloseButton.jsx`
```
<CloseButton label="Close Tynemouth" onClick={…} size="m"|"s" testId="…" className="…" ref={…} />
```
- `<button type="button" class="wf-close [wf-close--s]" aria-label={label} title={title}>` with an inline
  `<svg aria-hidden="true" focusable="false" viewBox="0 0 14 14">` path `M3.5 3.5l7 7M10.5 3.5l-7 7`, stroke
  `currentColor` 1.6, round caps.
- `title` defaults to `"Close (Esc)"` for `m`, to `label` for `s` (a dismissed note has no Escape binding);
  a caller may pass `title` explicitly (a ✕ whose surface has no Escape, e.g. a toast, passes its label).
- `label` is required and must start with `Close ` or `Dismiss ` (PropTypes custom validator; the guard also
  checks literal labels).
- React 19: `ref` is a plain prop, forwarded to the button (focus-return targets use it today).
- `onClick` receives the event; the component does not stop propagation (callers inside clickable rows already
  do, and some rely on bubbling, so U2 keeps each call site's existing handler verbatim).
- `...rest` is **not** spread (no hidden variants); `data-*` beyond `testId` is not supported.

CSS (`index.css`, one block, the only close rules after U2):
- `.wf-close` 28 × 28, `border-radius: 8px`, `border: 0`, `background: none`, `color: var(--ink-2-equivalent)`
  (use the app's existing secondary-ink value), `display: inline-grid; place-items: center`,
  `position: relative; flex: none`, hover `background` = the surface-light tint, `:focus-visible` the gold
  ring the app already uses for `.wf-guide-link`.
- `::after { content: ""; position: absolute; inset: -2px }` (32 px target); `.wf-close--s` 22 × 22 radius 6,
  glyph 12 px, `::after inset: -1px` (24 px).
- `@media (max-width: 639px) { .wf-close::after { inset: -8px } .wf-close--s::after { inset: -11px } }` (44 px).
- **Corner-anchored target** (review finding): prop `target="corner"` (class `wf-close--corner`) grows the
  `::after` only left and down (`top: 0; right: 0; bottom: -Npx; left: -Npx`), for a ✕ in a clipped scroll
  container's top-right corner. Required for the map card (`.wf-callout-head` sits in `.wf-callout-body`,
  `overflow-y: auto`; today's `::before` at `index.css` ~8849 grows left/down for this reason). U2 checks the
  grown target never overlaps the adjacent bookmark (`FavouriteToggle`).
- `prop target="44"`: a 44 px target at every width, for surfaces that have one today on desktop (aurora
  banners, `.wf-aurora-x` 44 × 44 at all widths): U2 must not shrink any existing desktop target.
- `@media (forced-colors: active)`: `color: ButtonText`; focus `outline: 2px solid Highlight`.

### `components/shared/Chevron.jsx`
```
<Chevron open={bool} variant="disclosure"|"tree" docked="top"|"bottom" size={14} className="…" />
```
- Decorative only: `<svg aria-hidden="true" focusable="false">`, path `M3 5.5l4 4 4-4`. The owning button
  carries `aria-expanded`; the Chevron never does.
- Rotation via classes, not inline style (Tailwind/no-inline-style rule): `.wf-chev` (0°), `.wf-chev--open`
  (180°), `--tree` (−90° closed, 0° open), `--up` (bottom-docked: 180° closed, 0° open).
  `transition: transform 150ms`; `@media (prefers-reduced-motion: reduce) { transition: none }`.

### `components/shared/Caret.jsx`
- 8 px filled triangle `M1 2.5h6L4 6z`, `aria-hidden`, class `wf-caret`. Never rotates (a menu's open state is
  the menu itself).

### `GuideLink`
- New `size` prop: `"default"` (today's 24 px) | `"compact"` (16 px drawn, 9 px glyph, `::after` → 24 px target,
  44 on the phone). Class `wf-guide-link--compact`.
- New optional `page` prop (a `GUIDE_PAGES` id), already supported by `useGuideDoor`, so Ask's two hand-drawn
  `?` (`AskDock.jsx` `.wf-ask-dock-help`, `AskSheet.jsx` `.wf-ask-sheet-help`) become
  `<GuideLink page="ask-photocast" label="Guide for Ask PhotoCast" testId="ask-dock-guide" />` (test ids kept).
  `section` becomes optional; PropTypes require one of `section` / `page`.
  Ask's door now also stops propagation and returns focus to itself (today it does neither: an improvement).
- Delete `.wf-ask-sheet-help` and the `.wf-ask-dock-help` modifier rules. `.wf-ask-dock-x` stays until U2
  (the dock's ✕ still uses it).
- The parent overrides (`.wf-lens .wf-guide-link`, `.wf-sec-bar-week > .wf-guide-link` on the phone) move to
  `size="compact"` in **U3**, not U1 (U1 makes no visual change beyond Ask's `?`).

### Tokens (`index.css` `:root`)
```
--r-badge: 4px; --r-ctl: 9px; --r-panel: 12px; --r-pill: 999px;
--h-ctl: 34px; --h-chip: 28px; --h-row: 36px;
--fs-kicker: 10px; --fs-meta: 11px; --fs-row: 12.5px; --fs-ctl: 13px; --fs-read: 14px; --fs-title: 16px;
@media (max-width: 639px) { :root { --h-ctl: 44px } }
```
Unused in U1 apart from the new primitives' own rules.

---

## 3. The guard (`frontend/src/test/controlsStandard.test.js`, U1)

Lives in `src/test/` (the repo's test root; the handoff's `src/__tests__/` path is not used here).

**JSX scan.** Every `src/components/**/*.jsx` is parsed with `espree` (`ecmaVersion: 'latest'`,
`sourceType: 'module'`, `ecmaFeatures: { jsx: true }`), added as an explicit devDependency pinned to the
version `eslint` already installs (no new package in the lockfile tree). Only **JSXText, string Literals and
TemplateElement cooked values** are checked; comments are never seen. Rules:

| Rule id | Fails on |
|---|---|
| `close-glyph` | `✕`, `✖`, `&#10005;`/`&#x2715;` (as decoded text), `×` used alone as a node's whole text |
| `disclosure-glyph` | `▾ ▴ ▸ ▲ ▼ ◂ ◀ ▶` |
| `arrow-go` | `→` |
| `close-text` | a JSXText or literal that is exactly `Close`, `Close · Esc`, `Dismiss` as a button's whole child |
| `close-label` | `<CloseButton label="…">` literals not starting `Close ` / `Dismiss ` |

Files exempt by design (not allowlisted, a fixed list in the test with a reason): `shared/Chevron.jsx`,
`shared/Caret.jsx`, `shared/CloseButton.jsx`, and the sort header (only `↑`/`↓`, not scanned).

**CSS scan** of `src/index.css` also fails on any `@media (pointer: coarse)` block other than the existing
`.wf-hc-hit` one (`index.css` ~2056; `WindowFirstHeatStripLabelInName.test.jsx` reads the first such block).

The font and radius rules: (comments stripped by a block-comment regex, which is safe in CSS):
- `css-font-under-9`: every `font-size` (or `font:` shorthand size) below 9 px, and every Tailwind
  `text-[Npx]` with N < 9 in JSX string literals.
- `css-radius-off-token`: every `border-radius` value whose each component is not one of `0`, `4px`, `9px`,
  `12px`, `999px`, `50%`, `var(--r-*)`.

**Allowlist** (`src/test/controlsStandard.allowlist.js`): entries `{ file, rule, count, reason }`. The test
fails when a file's count for a rule is **above** its entry (new violation) **or below** it (fixed but not
removed: the list must shrink in the same PR). A file with no entry has count 0. A `reason` is required and
non-empty. U1 generates the baseline from the tree, then a human (the Sonnet builder) writes a reason per entry
grouped by phase: `U2: close`, `U3: disclosure`, `U3: arrow`, `U4: radius`, `U4: font`, or a **principled**
reason that survives U4 (e.g. `→` in the legend's "poor → worth it" range).

Each phase's PR removes the entries it fixes; U4's acceptance is that every remaining entry's reason is
principled (no `U*:` prefix left). The test also asserts that no reason starts with a phase id older than the
current phase constant (`CURRENT_PHASE` in the allowlist file, bumped per PR) — a phase cannot merge with its
own leftovers.

---

## 4. U1 — primitives, tokens, guard (no visual change beyond Ask's `?`)

1. `shared/CloseButton.jsx`, `shared/Chevron.jsx`, `shared/Caret.jsx` + CSS; unit tests in
   `src/test/shared/` (role/name, title defaults, size class, ref forwarding, label validator, Chevron class per
   state, `aria-hidden`).
2. `GuideLink` `size` + `page`; Ask's two `?` onto it; tests (`getByRole('button', { name: 'Guide for Ask
   PhotoCast' })`, opens `ask-photocast`, click does not bubble).
3. Tokens in `:root`.
4. Guard + allowlist with reasons; `CURRENT_PHASE = 'U1'`.
5. `screen-spec.md` §3: a "Controls" subsection (the §1 table above, condensed), linking here.
6. `CLAUDE.md` cross-cutting invariant: "Controls follow `screen-spec.md` §3 Controls; `controlsStandard.test.js`
   enforces it (`docs/engineering/ui-controls-plan.md`)."
7. `changelog.d/20261128-ui-controls-u1.md`.
8. Guide: Ask's `?` look changes only slightly (border); grep `landing/guide/ask-photocast.html`; retake a shot
   only if it shows the dock header.

## 5. U2 — close and header order

- Every row of the handoff's Close table onto `CloseButton`, last in its header (C2). Labels: `Close the map`,
  `Close <place>` (map card), `Close Ask`, `Close the guide`, `Close <region>`, `Close <window>`, `Close <sheet
  title>`, `Close Best bet`, `Dismiss aurora alert`, `Dismiss NLC sighting`, `Dismiss note`, … (exact words set
  in the U2 brief from each title). Banners, notes, toasts → `size="s"`.
- Text closes ("Close · Esc", "Close", "Dismiss") become `CloseButton`, except **Run progress** and **chunk
  error** whose "Dismiss" ends a state rather than closing a surface: they stay labelled quiet buttons with
  clearer words if needed (decided per site in the U2 brief).
- **Phone Ask peek** (review finding): the ✕ becomes `CloseButton` "Close Ask" in every phase and does
  `park(); onClose();` with no `clear()` and no `aria-describedby`. A settled answer then lands in the existing,
  designed and tested **minimised** state (`utils/askPeek.js` 67–74; ask-photocast-plan F4/D-4), the same as
  Escape or a second Ask press today; focus follows the existing `handOnTarget` (door when minimised, Ask button
  when collapsed). "New conversation" is **not** a new button in the field row (the 320 px row cannot hold it,
  `index.css` ~14400): render the shared `<AskClearAnswer inputRef={inputRef} />` in `.wf-map-peek-ask-body`
  after `AskConversation`, as the sheet and dock do. It already hides outside `SETTLED_PHASES` (never clears a
  charged answer being fetched) and moves focus to the field first. Locked (upsell) state unchanged.
  Rewrite: `MapPeekAsk.test.jsx` (✕-on-settled focus/clear cases), `AskPeekStateTable.test.jsx` (✕ on an answer →
  minimised), `AskPeekChain.test.jsx`; add peek `ask-clear` cases. Update the `MapPeekAsk.jsx` docstring,
  `AskClearAnswer.jsx`'s header comments, and ask-photocast-plan §2.7's ✕ row.
- `BottomSheet` gains an optional `onClose`-driven ✕ via `CloseButton` in its header slot (its consumers today
  draw their own); `Modal` unchanged (consumers pass `CloseButton`).
- Delete the 14 classes: `.wf-map-screen-close`, `.wf-callout-close`, `.wf-ask-dock-x` (close use), `.wf-guide-x`,
  `.wf-land-x`, `.wf-sheet-x`, the Best bet text close, aurora/lite-aurora close rules, `.nlc-x`, the peek's ✕
  rules, BottomSheet's round ✕, `ScreenNote`/`YourPlacesRow`/`UndoToast`/Find-note ✕ rules,
  `.wf-viewline-upsell-dismiss`, Run progress / Sky Eval check close styles. Empty `close-*` allowlist entries.
- Must hold: `mapForeignModal.js` selectors and `closeShellLayers` still find each surface; no new history
  entries; Escape order unchanged; every focus-return target that pointed at an old ✕ ref points at the new one.
- Tests: switch `getByTestId('…-close')` only where the test id changes; prefer `getByRole('button', { name:
  'Close …' })` in new assertions.

## 6. U3 — marks and segments

- Every disclosure in the handoff's list onto `Chevron` (row is the button, `aria-expanded`), no "Open ▴" /
  "Details" / "Open"/"Close" aria-labels on the toggle (the row names its content; `aria-expanded` carries
  state). Trees (`WindowFirstHeatStrip` quiet days, `DataGrid`, `DispositionBreakdown`, `JobRunSections`) use
  `variant="tree"`. Bottom-docked panels use `docked="bottom"`.
- Menus/popovers (Regions, Filters, verdict pill) onto `Caret`.
- In-app `→` → `›`; external stays `↗`; the legend range `→` stays (principled allowlist entry).
- One segmented control: `.wf-seg` gains radiogroup semantics (`role="radiogroup"`, `role="radio"` +
  `aria-checked`, roving tabindex, arrow keys); `.wf-sheet-seg` and `.wf-map-peek-tide-seg-group` move onto it
  and their CSS is deleted.
- `GuideLink` parent overrides → `size="compact"`; overrides deleted.
- Guide copy: `Open ▴`, `Details`, `▾ ▴ ▸` in `map.html`, `this-week.html`, `night-sky.html`,
  `further-ahead.html`. Landing hero/feature shots retaken after U3 if they show a changed control.

## 7. U4 — buttons and tokens

- Surface by surface (map, This week, sheets, Ask, Operations last): radius, height, type onto the tokens per
  the C7 mappings; remove every sub-9 px size; action pills ("Zoom to it", "Show in This week", …) → 9 px-radius
  secondary buttons; `btn-primary`/`btn-secondary` restyled on the tokens.
- The guard's CSS rules go strict (allowlist entries for `css-*` empty or principled); `CURRENT_PHASE = 'U4'`.
- The phone keeps 16 px inputs and 44 px targets.

## 8. Every phase

- Build/verify per CLAUDE.md: Sonnet builds in its own worktree; the four frontend commands, diff-cover, the E2E
  smoke; adversarial review of the diff; browser check against the local backend (8083) on desktop and phone
  (375 × 812); before/after screenshots per surface touched in the PR.
- Guide: grep `landing/guide/*.html` for the changed names and glyphs; retake every guide shot where a changed
  control is visible, from a local build (illustrative data, "development build" caption, webp at 2×); list them
  in the PR.
- Check the handoff's acceptance list in the PR body.

## 9. Departures from the handoff

- Guard path `src/test/` (the repo's test root), not `src/__tests__/`.
- The guard counts per file and rule and fails in both directions, so the allowlist cannot go stale.
- `GuideLink` parent overrides move in U3 (U1 promises no visual change beyond Ask's `?`).
- `CloseButton`'s tooltip on `size="s"` is its label, since notes and banners have no Escape binding.
- Run progress / chunk error "Dismiss" may stay a labelled quiet button (C1: "a ✕ only closes"; ending a
  state is not closing a surface) — decided per site in U2.

---

## 10. Review round 1 (2026-11-28): amendments that override the sections above

Lenses run: a11y, dialog stacking/Escape, phone-only, Ask peek, test churn/guard. Findings folded in above
(§1 phone query, §2 corner/44 targets, §5 Ask peek) and here:

- **C5 keeps `aria-pressed`.** `WindowFirstLensBar.jsx` (header comment), `WindowSpotSheet.jsx` and the tide
  group in `MapView.jsx` record a deliberate decision: a half-built radiogroup announces arrow-key roving it does
  not deliver. U3 folds the three segmented controls into one **visual** control (`.wf-seg`) with
  `role="group"` + `aria-label` and `aria-pressed` buttons; no radiogroup. (Departure from the handoff's C5.)
- **Sort (DataGrid).** `data/DataGrid.jsx` has no table/columnheader roles, so `aria-sort` has nowhere to sit.
  U3 changes its ▲/▼ to ↑/↓ and keeps the state in the header button's `aria-label`; C3's `aria-sort` applies
  only where a real `<th>`/`columnheader` exists. DataGrid is named in the U1 allowlist (`U3: sort glyph`).
- **Chip-remove ✕** (`ask/AskContextChips.jsx`, `ask/AskInputRow.jsx`, "Remove … from the question"): removing
  a chip is part of the chip pattern, not a close. They stay as they are with **principled** allowlist entries
  ("chip remove, C5"); U2 swaps the text ✕ for the same drawn SVG via a tiny `shared/RemoveMark` only if it is
  free; otherwise they stay.
- **Focus after a dismiss.** Every `size="s"` caller in U2 names where focus goes when the ✕ unmounts (today
  `ScreenNote` via `WindowFirstShell` and `NlcSightingBanner` drop it to `<body>`); tests assert it.
- **Forced colours:** `.wf-close:hover { outline: 1px solid Highlight }` inside `@media (forced-colors: active)`,
  following the app's existing pattern (`index.css` ~1776).
- **Names, not duplicates.** `size="m"`: `aria-label` = label, `title="Close (Esc)"`, plus
  `aria-keyshortcuts="Escape"` only where the surface actually binds Escape (prop `escape`, default true for `m`).
  `size="s"`: no `title` (it would only repeat the name).
- **Overlap.** The 44 px phone target must not cover a neighbour: headers with an icon action beside the ✕
  (map card, sheets with bookmark) use `target="corner"` and/or a header `gap` ≥ the inset; U2 asserts with
  `getBoundingClientRect` in the browser check, not in jsdom.
- **Guard CSS scope:** every `src/**/*.css` (e.g. `components/NlcSightingBanner.css`), not only `index.css`.
- **BottomSheet already draws a ✕** (`BottomSheet.jsx` ~208, `bottom-sheet-close`, ~15 unit tests and
  `e2e/back.spec.js`). §5's "gains an optional ✕" is wrong: U2 **restyles** that ✕ as `CloseButton`, keeps its
  test id and absolute position (`reserveCloseStrip` maths, `BottomSheetTall.test.jsx`), names it
  `Close ${label}`. `WindowSpotSheet` drops its body "Close · Esc" when `presentation === 'sheet'` (no two ✕).
- **Name collisions.** The BottomSheet scrim is `role="button" aria-label="Close"`; U2 makes it `aria-hidden`
  and non-focusable as `MapScreen`'s scrim is (Escape and the ✕ remain), or renames it "Close <label> (outside)"
  if a test proves a keyboard path needs it. `MapCallout.jsx` ~953's bare "Close" gets its place name. New
  tests use exact-name queries.
- **`.wf-land-x` carries layout.** `MapRegionPanel`/`MapWindowPanel` take grid row and `align-self` from it and
  `test/mapWindowPanelCascade.test.js` reads it. U2 moves those onto `.wf-reg-panel-x` / `.wf-win-panel-x`
  (placement only) and rewrites that test, as a named step.
- **Refs.** `CloseButton` forwards `ref` to the `<button>` (React 19 ref-as-prop), with a test; `GuidePanel`
  and `MapCallout` focus their ✕ through it.
- **Ask's GuideLink.** Stopping propagation is safe (outside-press listeners use pointer/mousedown;
  `useBackLayer` captures click). Focus return in the dock still goes through `doorInDock`
  (`GuideContext.jsx` reads `document.activeElement`); U1 does not claim an improvement there.
- **espree** is already hoisted (`package-lock.json`, 11.2.0, eslint's dep). Add `"espree": "11.2.0"` exactly to
  `devDependencies` and run `npm install` so the root `packages[""]` block matches (`npm ci` fails otherwise).
  No new package; the lockfile's root block does change.
- **Guard scope:** all of `src/**/*.{js,jsx}` except `src/test/**` (glyphs reach the screen from `utils/`
  too: `movement.js`, `skyEval.js`, `travelDays.js`, `App.jsx`, contexts). `JSXText` is decoded by espree, so
  `&#10005;`, `&times;`, `&#9662;` are caught; `×` as multiplication is safe under the whole-node rule.
- **Data marks.** ▲/▼ as deltas ("▲0.6", `utils/movement.js`) and sort markers (`Chips.jsx` `<option>`s) are
  data, not disclosure: principled allowlist entries ("data mark: delta" / "sort marker"); U3 moves sort
  markers to ↑/↓.
- **Test ids stay.** ~275 `getByTestId` calls hit close/dismiss ids (`map-screen-close` 41, `wf-map-peek-ask-x`
  21, `guide-close` 20, …) plus ~22 e2e clicks. Every migration passes the old `data-testid` through
  `CloseButton`'s `testId`; churn is limited to name and glyph assertions.
- **Guard messages** print file, rule, found count and allowed count, and tell the author to lower the entry
  when the count fell. `CURRENT_PHASE` is bumped in each phase's PR.
- **Coverage:** the allowlist is under `src/test/**` (excluded). The three primitives count at 95/90 per file;
  the label validator's error branch gets a test.

---

## 11. U5 — the component layer onto the scale (added 2026-11-29, after U4 #2007)

U4 put every **stylesheet** radius and font size on the scale. The components still carry their own: on
`main` after #2007, `src/**/*.{js,jsx}` (excluding `src/test`) holds ~330 Tailwind arbitrary font sizes
(`text-[13px]` 93, `text-[11px]` 91, `text-[12.5px]` 73, `text-[10px]` 67, `text-[12px]` 34, `text-[11.5px]` 33,
`text-[10.5px]` 7, `text-[9.5px]` 6, `text-[15px]` 6, `text-[13.5px]` 4, `text-[9px]` 3, `text-[14px]` 3, and
display sizes 18–34 px), 20 arbitrary radii (`rounded-[10px]` 6, `rounded-[2px]` 6, `rounded-[3px]` 3, 5 px ×3,
4 px, `inherit`), Tailwind's named sizes (`text-xs` 424 = 12 px, `text-sm` 183 = 14 px; `rounded` 106 and
`rounded-sm` 23 = 4 px, `rounded-md` 11 = 6 px, `rounded-lg` 46 = 8 px, `rounded-xl` 33 = 12 px, `rounded-t-2xl`
1 = 16 px), and inline `fontSize`/`borderRadius` styles in `HealthIndicator.jsx` and `WindowSpotCard.jsx`
(which also breaks the "Tailwind only, no inline styles" code standard). Stylesheets have two off-scale font
sizes left (12 px ×2, 15 px ×1) and 48 `9px` sizes, which C7 allows only for uppercase mono badges.

**Approach: name the scale in Tailwind, then use the names.**

1. **`@theme` utilities for the scale** (in `index.css`'s first `@theme`): `--text-kicker: var(--fs-kicker)`,
   `--text-meta`, `--text-row`, `--text-ctl`, `--text-read`, `--text-title` (each with a `--line-height` that
   keeps today's computed line height where the site relied on Tailwind's default), and `--radius-badge:
   var(--r-badge)`, `--radius-ctl`, `--radius-panel`. Utilities: `text-meta`, `rounded-ctl` … Check first that
   no `--color-<name>` collides with a new `text-<name>`.
2. **Remap Tailwind's named sizes onto the scale** in the same `@theme`, so the ~700 named call sites need no
   edit: `--text-xs: 12.5px` (from 12), with `--text-xs--line-height` pinned to today's 16 px so rows do not grow, `--radius-md` and
   `--radius-lg: var(--r-ctl)` (6 / 8 → 9), `--radius-xl` and `--radius-2xl: var(--r-panel)` (12 / 16 → 12).
   `text-sm` (14), `text-base` (16), `rounded`/`rounded-sm` (4), `rounded-full` are already on the scale.
   `text-lg`/`xl`/`3xl` are display (Newsreader headings) and stay. `rounded-xs` (2 px) is not used.
3. **Every arbitrary call site moves to a name**, C7 mapping: 9 stays 9 only for uppercase mono badges
   (`text-[9px]` is then allowlisted as "uppercase badge"), otherwise 10; 9.5 and 10 → `text-kicker` (the
   scale's 10, whatever the label's case); 10.5 and 11 → `text-meta`; 11.5, 12 and 12.5 → `text-row`; 13 →
   `text-ctl`; 13.5–15 → `text-read`; 15.5–17 → `text-title`; 18 px and above are display and stay arbitrary.
   Radii: 4 → `rounded-badge`; 5 and 10 → `rounded-ctl`; 2–3 px on drawn data marks (bars, swatches, ticks)
   stay and are allowlisted with a reason; `inherit` stays.
4. **Inline sizes → classes**: `HealthIndicator.jsx` and `WindowSpotCard.jsx` move `fontSize`/`borderRadius`
   (and the rest of each static style object) to Tailwind classes or a `.wf-*` rule; dynamic values only may
   stay inline.
5. **Stylesheets' last off-scale sizes**: 12 → 12.5, 15 → 14; each `9px` that is not an uppercase mono badge →
   10 px (the 48 are judged one by one; Leaflet's attribution control is third-party chrome and may stay 9 px as a
   principled entry if 10 crowds the map footer).
6. **Guard rules** (new, strict at once, `CURRENT_PHASE = 'U5'`):
   - `jsx-font-off-scale`: a `text-[Npx]` literal whose N is under 18 (sizes ≥18 are display).
   - `jsx-radius-off-token`: a `rounded(-side)?-[Npx]` literal (`inherit` and `var(--r-*)` pass).
   - `jsx-inline-size`: an object-literal `fontSize` or `borderRadius` property in a JSX `style` with a literal
     value (string or number).
   - `css-font-off-scale`: a px `font-size` in CSS not in {9, 10, 11, 12.5, 13, 14, 16} and under 18. `9px` is
     on the scale here; the uppercase-badge judgement is the reviewer's, not the guard's.
   - Each rule's scan unit-tests in `controlsStandard.scan.test.js` (hit, miss, and the display/`inherit`
     exemptions).
7. **Order and checks**: surface by surface as U4 (map, This week, sheets, Ask, then Operations — Operations
   holds most of the `text-xs`/arbitrary sites and its tables are the tightest). Before/after screenshots for
   each surface on desktop and phone; Operations at 1280 and 1024 wide on every tab (Runs, Model Config,
   Scheduler, Travel Days, Locations, Regions, Areas, Tides, Users, Waitlist, Sky Eval, Hot Topics, Warnings,
   Rewind), because +0.5 px on every `text-xs` can wrap a table cell or a button label.

Out of scope: heights in components (`h-8`, `py-1` …) — the controls that matter took `--h-ctl` in U4; a sweep
of component heights is a separate question. The public site (`landing/`) has its own type and is untouched.

### 11.1 Review round (2026-11-29): amendments that override §11

- **Two PRs.** **U5** is every surface except Operations: the `@theme` scale utilities, arbitrary and inline
  sizes onto them, the stylesheets' last off-scale sizes, and the four guard rules (strict at once, with the
  Operations files' hits allowlisted as `U6:` entries; a `U5b:` prefix would read as principled, since the phase
  test is `/^U(\d+):/`). **U6** is Operations (`components/{runs,skyeval,scheduler,data,locations,users,
  subregions,traveldays,regions,tides}` and the Operations shell) plus the named-size remap of step 2, because
  most of the 424 `text-xs` sites are there; U6 empties every `U6:` entry and sets `CURRENT_PHASE = 'U6'`.
- **No line heights on the new utilities.** Tailwind sets `line-height` only when a `--text-X--line-height`
  key exists; today's `text-[11px]` sites inherit leading, so `text-meta` etc. get no key. Only the `text-xs`
  remap pins `--text-xs--line-height: 16px` (Tailwind's default is unitless `calc(1 / 0.75)`, 16.67 px at 12.5).
- **Utility names follow the tokens** (`text-kicker` is the scale's 10 px for any label, caps or not; the name
  is the token's, kept so `--fs-*` and `text-*` read as one list). Non-uppercase `text-[9px]` sites
  (`MastheadTickLine.jsx` ~459, `RunsLiveStrip.jsx` ~72) go to 10.
- **Inline sizes are wider than two files:** also `ScoreBar.jsx`, `RunProgressRow.jsx`, `WindowFirstShell.jsx`,
  `MapView.jsx`, `ProPill.jsx`, `InfoTip.jsx` (module-level style constants) and `ProvisionalMark.jsx`.
  `jsx-inline-size` scans every `fontSize`/`borderRadius` property of any object literal in a `.jsx` file whose
  value is a literal, and passes on-scale values (`'50%'`, `'999px'`, `var(--r-*)`, scale px). SVG `<text
  fontSize=…>` attributes are exempt (charts, ~30 sites, all on the scale).
- **`css-font-off-scale` skips `var()` fallbacks** or the fallbacks are put on the scale (`var(--side-val,
  10.5px)` ~13533); `--side-*` definitions (~9709–9748) are checked by eye in U5.
- **`rounded-xs` (2 px) is used 6 times** (RunsCostView, CostChangeTable ×3, PromptTestRuns, Chips): data marks,
  left alone; judged in U6.
- **Tests that change** (named so the builder does not delete intent): `HealthIndicator.test.jsx` ~269 (its
  "matches the cog and Sign out" premise is gone; re-derive), `Pagination.test.jsx` ~121, `PostcodeCapture.test.jsx`
  ~177, `MapWarningChips.test.jsx` ~85, `travelDaysEdges.test.js` ~102/110 (the class string in
  `utils/travelDays.js` ~346 — utils are in scope), `mapPhoneChromeCascade.test.jsx` ~552/793.
- **Screenshots also cover** RegisterPage, ChangePasswordPage, UserSettingsModal, PostcodeCapture,
  AuroraSimulateModal and a BottomSheet (`rounded-t-2xl` 16 → 12 lands in U6 with the remap).
- **Docs:** `screen-spec.md` §3 C8 names the rules and the phases (U1–U6); changelog entry per PR.

### 11.2 U6 done (2026-11-29): where it departed from §11.1

- A fifth guard rule, `jsx-radius-named-off-scale` (plus `css-radius-named-off-scale` for `@apply`), flags Tailwind's `rounded-xs` (2 px), `rounded-3xl` and `rounded-4xl`, which the remap leaves alone; its six uses
  are colour swatches (data marks) and are principled entries beside the 2 and 3 px arbitrary swatch and bar corners.
  None of `rounded-3xl`/`4xl` is used today.
- The remap changed widths, and a before/after DOM measurement (every text element's line count and clipping, Operations
  at 1280, 1024 and 390, plus the reader surfaces) found three wraps, fixed narrowly: the Users "Last active" cell
  (`whitespace-nowrap`, column `1.1fr`, Status `1.25fr`; see the 390/768 check in the review commit), the Sky Eval lane stat cells (`px-2.5`), and the Runs Day summary
  sub-lines on a phone (`max-[639px]:text-meta`).
- The seeded backend has no run history, so the Runs, Cost and Timing tables were measured empty.
