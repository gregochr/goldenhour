# Fell restyle plan

**Status:** reviewed 2026-12-15 (six lenses: spec and invariants, gates and phasing, contrast, heat ramp and map, data and settings, design against goals). F1 is cleared to build; F2 to F6 wait on the owner decisions below. Source: the Claude Design handoff in
`docs/design/fell-restyle/` (`README.md` holds the token table and the four agreed refinements,
`CLAUDE_CODE_PROMPT.md` the phase-by-phase build brief, `Fell Screens.html` the prototype,
`screenshots/` the targets).

**Why:** a UX review on 2026-12-15 found that PhotoCast reads at a glance as "a Claude design":
serif wordmark over uppercase mono kickers, gold on warm near-black, outlined badges, middots.
Fell replaces the colour, type and finish, adds a light theme and makes a few layout fixes. The
structure, the flow, the heat-map cards and every feature stay.

**Owner rules that apply:** no feature flags and no old-theme fallback; whatever is replaced is
deleted in the same PR (code, CSS, tokens, fonts, tests, docs). Sonnet builds each phase in its
own worktree; one PR per phase, in order, each through CI and the Codex gate before the next.

## Phases (amended after review)

The detail of each phase is `CLAUDE_CODE_PROMPT.md`; where it disagrees with this plan, this plan
wins. The prompt's F1 and F2 were too large for one reviewable PR each, so they are split.

| Phase | Scope | Waits on |
|---|---|---|
| F1 | Type: Figtree, no mono, no serif, no uppercase kickers, ALL-CAPS display strings to sentence case, the guard rules, the spec's type text | nothing |
| F1c | Middots between facts, through one shared facts component; site-by-site (about 320 source literals, 760 test assertions). Further ahead's middots are left to F5 | F1 |
| F2a | Pure rename codemod of `plex-*` tokens to role names, values unchanged, zero visual change; merged fast when no other UI PR is open | F1c |
| F2b | Fell dark values, collapsed duplicates, surface-step cards, the best-window ring | D1, D2 |
| F2c | Raw hex and rgb literals become tokens; the colour guard (excludes `src/test`, Met Office colours, ramp stops) | F2b |
| F3 | The dark heat ramp only, from a signed-off table of all 8 stops | D3, D4 |
| F4 | Light tokens, the light ramp, theme repaint keys, Esri light basemap, Appearance setting | D5, D6 |
| F5 | Layout: warning chip, map chrome table, place panel, Further ahead, header light times | D7 to D12, the second mock pass |
| F6 | Landing and guide, visual only | F5 |

## Planner's amendments (before review)

1. **`screen-spec.md` is amended in the phase that changes it, not worked around.** At least:
   §3 Type (F1), §3 C7 tokens and C8 guard rules (F1 type sizes and kicker rules; F2 radii
   12 / 16 / 18), §3 Warnings (F5), §4 Masthead and §5 item 1 (F5, phone light times return),
   §5 item 6 (F5, the browser list + detail).
2. **Phone masthead light times reverse spec D4.** D4 removed them from the phone on purpose. The
   handoff puts the two golden times back, stacked, with no added height. This is the owner's
   call (README "agreed with Chris"), so F5 amends §4, §5, §6.4 and §10, and the guide.
3. **Leave by already exists** (`frontend/src/utils/leaveBy.js`, used by the spot card, the sheet
   and the map callout). F5 reuses it; it never adds a second derivation. Where the handoff's
   rule (start of the rated light, rounded down to 5 min) differs from `leaveBy.js`, F5 lists
   the difference and asks the owner before changing the shared function.
4. **Warnings.** `weather-warnings.md` forbids a Met Office icon or triangle; the level word in
   the official colour is the rule. The chip (level word on the official colour, black text) is
   checked against that reference and the Met Office style rules in F5's plan.

## Review log (2026-12-15)

Findings that change the plan, checked against the code by the planner. Each phase brief
carries the ones that apply to it.

**F1 (type)**
- The "uppercase anywhere, no allowlist" guard cannot pass: user copy ("One uppercase letter" in
  `auth/ResetPasswordPage.jsx`, `ChangePasswordPage.jsx`, `RegisterPage.jsx`), comments and tests.
  The guards become rules in `controlsStandard.scan.js` that look at class tokens and CSS
  declarations only, excluding `src/test` and comments.
- `controlsStandard` justifies its 20 `css-font-9` entries and `BrandLockup`'s 9 px as "uppercase
  mono badges"; F1 makes that false. Each site rises to 10 px or gets a new reason, and the C7
  text changes with it.
- Font metrics change, and the required E2E smoke measures layout (13 box assertions); F1 runs it
  and re-measures the documented width budgets (`windowFirstCards.js` "66px at 11px IBM Plex Mono").
- Literal capitals that tests pin by accessible name ("OTHER WINDOWS", "LAYERS") change with
  their tests. Enum values (SUNRISE, TIDE…) are data, not display text, and stay.
- `--color-plex-coral` has 37 users: its deletion moves to F2.
- The masthead light strip only takes the font token in F1; F5 rebuilds it once.
- Spec text F1 makes wrong: §3 Type, Side-column scale (mono kickers), C7 ("9 only for uppercase
  mono badges"), C8's rule list, §4 gone note ("mono text"). SB4's `AVG / range` words and the
  `PRO` pill go to sentence case ("avg", "Pro"); the PR names both for the owner.

**F2 to F4 (colour and ramp)**
- Contrast, measured: dark 3★ `#7F7C6C` takes neither ink at 4.5:1 (4.20 / 4.25), replace with
  `#86826F`; light 1★ and 2★ are indistinguishable and the light ramp is not monotonic (1★
  `#4F6888` proposed); light `sun` fails on chip (`#9A5500` proposed); chips and inputs need a
  1 px boundary at 3:1 (dark `#64768B`, light `#6F8095`); the light best-window ring needs
  `#B86E12`; region labels over the field need a halo; the a11y suite needs light projects.
- For red-green colour vision 4★ and 5★ collapse to similar khaki: colour never carries a rating
  alone (the star number is always shown) and 5★ gets a non-hue cue.
- The README gives 6 heat colours; `STOPS_TEMP` has 8 stops at uneven positions. All 16 stops (dark
  and light) are written out and signed off before F3. In Fell 4★ is brighter than 5★, reversing
  the ramp's rule and the bloom's premise.
- Canvases repaint only on threaded keys (`colourMode`); F4 adds `setTheme` and a theme key on
  the same paths. `heatFieldDraw.js` hard-codes sea and land.
- Appearance: settings load after auth, and the CSP blocks inline scripts, so no-flash needs an
  external `theme-boot.js` either way. `index.html` hard-codes `theme-color`.

**F5 (layout)**
- About 15 things float over the map today with no home in the mock (Best bet · why, hot-topic
  chips, big-seas line, Find rows, the colour key, the Legend panel with the reach-rings toggle
  and hatch key, the 4-day topic strip, the desktop tide strip, the Lite viewline chip, counts
  footer, lens note, scored toast, the desktop Ask field and origin chip). F5's plan maps each to
  a destination in a table; nothing is deleted without the owner.
- The phone has no stepper pull-down (`map/WindowControl.jsx`: "there is no listbox to open");
  the desktop menu is a `role="listbox"`. From Home opens Find, a dialog. F5 names the real
  surface and its layers.
- Moving the light off the phone map header reverses D4 there too (§6.4, §10, `map-tab.md`).
- The Met Office credit cannot move into the one-line map credit: it carries the licence link,
  the stale line and the `?` (`WarningFooter`).
- Leave by today is the place's event time minus drive minus `SETUP_MINUTES = 20`; "what the place
  is rated for" is not served. Blue hour per place is not in briefing slots. Directions links are
  new and carry only the place's coordinates.
- Header light: "Golden 15:39" is the served sunset, the end of golden hour; golden-hour start is
  not served. No postcode returns 204 (the nudge); away origins change the times.
- Further ahead's labelled facts are not served (`ComingUpFact` has no label); `family` has seven
  values, not four; "first row worth acting on" is not served.
- Deleting "Zoom to it" leaves past-window panels with no action.
- F6 must not regenerate `field-*.webp` (the owner's photograph, "Never replace them") or swap
  the production `map-phone.webp` for a local capture; landing copy stays as written.

**Design**
- Fell still reads as a template, a generic SaaS dashboard; the photographs from the brief were
  dropped. The type choice is one token once F1 lands, so it can change later at little cost.
- The mock clips the Rating control and Your places at 390 px; day names are still mixed
  ("Wed sunrise", "Tomorrow Wed 16", "Wednesday sunrise"); most states have no mock (quiet days,
  gone note, Lite upsells, empty hint, phone place sheet, Ask open, dialogs, Operations, 320 px,
  640 to 1023 px).

## F2 plan (drafted 2026-12-15, before its review)

Inventory taken on `main` at fac6399: 100 `--color-*` tokens in `index.css`. Non-test use of the
neutrals: `plex-text-secondary` 681, `plex-text` 526, `plex-text-muted` 396, `plex-border` 329,
`plex-gold` 269, `plex-border-light` 130, `plex-coral` 98, `plex-surface` 80, `plex-surface-light`
77, `plex-panel` 75, `plex-bg` 68, `plex-error` 45, `plex-ok` 22. About 500 colour literals
(hex, `rgb()`, `oklch()`) sit outside token declarations: 310 in `index.css`, 190 in 51 JS/JSX
files (`skyEval.js` 21, `topicPalette.js` 17, `scoreRamp.js` 15, `MastheadLight.jsx` 12,
`warnings.js` 10, …).

### F2a: rename only (zero visual change)

A committed codemod (`frontend/scripts/fell-rename-tokens.mjs`, deleted in F2c once the guard
holds) rewrites names, never values. It touches `--color-<old>` and Tailwind utilities
`<prefix>-<old>` with any variants and an opacity modifier (`hover:bg-plex-gold/20`), in
`frontend/src` (tests included), `frontend/index.html`, `landing/photocast.css` comments,
`landing/README.md` and `docs/engineering/` (reference docs and `screen-spec.md`). It never
rewrites a bare word: `home` and `tide` are also test ids and class names, and both keep their
token names anyway.

| Old | New | Note |
|---|---|---|
| `plex-bg` | `bg` | |
| `plex-panel` | `panel` | folded into `surface` in F2b |
| `plex-surface` | `surface` | |
| `plex-surface-light` | `chip` | |
| `plex-text` | `ink` | |
| `plex-text-secondary`, `panel-ink` | `ink-2` | identical values, so the two names merge here |
| `plex-text-muted` | `ink-3` | its two scoped overrides (the map view and `bottom-sheet-root`) stay as `--color-ink-3: var(--color-ink-2)` until F2b |
| `plex-text-faint` | `ink-4` | decorative only, never text |
| `plex-gold` | `focus` on `outline-*`, `ring-*` and stylesheet `outline` / focus `box-shadow` lines; `on` everywhere else | split by role so F2b can colour focus blue without touching fills. Every split site is listed in the PR |
| `plex-gold-light` | `on-hover` | |
| `plex-border` | `line` | |
| `plex-border-light` | `line-2` | |
| `plex-coral`, `plex-coral-bright` | `alert`, `alert-2` | |
| `plex-error` | `danger` | |
| `plex-ok` | `ok` | stays apart from `verdict-go` (the index.css note: a form result is not a forecast verdict) |
| `plex-astro*`, `plex-aurora*`, `plex-dawn` | the same without `plex-` | |
| `--wf-yours`, `--wf-mast-edge` | `--color-yours`, `var(--color-line)` | the mast edge is `plex-border`'s value as a literal |

Every other token keeps its name (they already name a channel). Before writing, the codemod
asserts no new name already exists. Proof of zero visual change: Sonnet captures the E2E smoke
stack's screens (This week, the map view, the location sheet, Operations; desktop and 390 px) on
`main` and on the branch and shows they are pixel-identical; a split site that differs is a bug.
Tests: the codemod rewrites class assertions with the source; `map-glance.spec.js`'s
`span.text-plex-text` becomes `span.text-ink`. A new test asserts no `plex-` string in
`frontend/src` outside `src/test`. F2a opens when no other UI PR is open and merges as soon as
it is green, because it touches about 2,000 lines.

### F2b: Fell dark values

| Token | Value | Measured (bg / surface / chip) |
|---|---|---|
| `bg` | `#0E141B` | |
| `surface` | `#172029`; `panel` deleted, its sites move to `surface` | |
| `chip` | `#1F2A36` | |
| `ink` | `#EDF2F7` | |
| `ink-2` | `#A9B6C5` | |
| `ink-3` | `#93A1B2`; both scoped overrides deleted | 7.03 / 6.26 / 5.53 |
| `ink-4` | `#56657A` | 3.12 / 2.77 / 2.45, decorative only |
| `on`, `on-ink`, `on-hover` | `#EDF2F7`, `#0E141B` (new; text on an `on` fill, replacing `text-bg` on gold fills), `#FFFFFF` | |
| `focus` | `#8DB4FF` | focus rings turn blue: intended |
| `accent`, `go`, `go-ink` | `#F2A94B`, `#F2A94B`, `#1A1206` (new) | accent 9.30 / 8.28 / 7.31 |
| `verdict-5`, `-4`, `-3` | `#FFB35C`, `#F3C27A`, `#C8D1DC` (new; star text) | |
| `line` | `#26323F`, decorative hairlines only | 1.42 / 1.26 / 1.12 |
| `line-2` → `edge` | `#64768B`, the 1 px boundary of chips and inputs (D2) | 3.97 / 3.53 / 3.12 |
| `alert`, `alert-2`, `danger` | one token, `danger` `#FF7B72`; `danger-2` `#FF9B94` for hover | 7.34 / 6.53 / 5.77 |
| `ok` | `#6FCF97` | 9.74 / 8.66 / 7.66 |
| `yours`, `tide`, `topic-night-sky`, `topic-sun-moon` | `#C9A0E8`, `#6CC3E0`, `#B8A4F0` (the README's meteor), `#F2A94B` (sun); `tide-light` and `tide-pale` re-derived from the new tide | |
| `heat-sea` | `#0B1016` (the README's sea); land and coast belong to F3 with the map | |
| `ring-best`, `ring-best-glow` | `#F2A94B`, `rgba(242,169,75,.38)` | |
| `card-line` (new) | `transparent` in dark; F4 sets light's | |

The planner picked `ink-4`, `line`, `on-hover`, `danger`, `danger-2`, `ok` and `card-line`; the
README names none of them. Each is measured above; the owner may veto any in the PR.

F2b also:
- Gives cards the surface step: radius 16, `border-card-line` in place of each uniform card
  outline, no shadow in dark. Borders that carry meaning (focus, the selected place, the best
  window) stay.
- Sets radii: controls 12, cards 16, panels 18 (`--r-ctl`, a new `--r-card`, `--r-panel`), and
  amends `screen-spec.md` §3 C7 and the Side-column scale (`--side-radius`), C1 ("gold focus
  ring") and C4 ("Primary (gold …)", "border-light").
- Draws the best window's 2 px ring and glow (it is the only card that glows) and its accent
  "Best this week" line.
- Re-measures every channel token that keeps its name (`verdict-*`, `topic-*`, `badge-*`,
  `run-*`, `runbar-*`, `sky-*`, `standdown-*`, `outside-*`, `star*`, `eclipse`, `nlc`, `snow`,
  `aurora*`, `astro*`, `dawn`, `scheduler-*`, `test-*`, `skyeval-version`, `close-to-home*`,
  `home`, `segment-active`, `picks-*`) on `bg`, `surface` and `chip` at the size it is drawn, and
  lists each failure with a replacement. Warm-tinted neutrals (the `runbar` ramp built on bone,
  `star-off`, `sky-track`, `scheduler-repeating`, `picks-outline`, `outside-plate`) move to slate.
  A token with no consumer is deleted.
- Sets `index.html`'s `theme-color` to `#0E141B`.
- Rewrites the tests that pin old values: `authTokens.test.js` (`#181210` as the page),
  `topicPalette.test.js` (contrast against `#181210`), `mastheadColours`, and any other the suite
  finds. A test that measures contrast keeps measuring it, against the new surfaces.

### F2c: literals and the colour guard

- Each literal becomes a token, a `color-mix()` of tokens, or is deleted. JS that paints a canvas
  or a Leaflet layer (`topicPalette.js`, `heatFieldDraw.js`, `skyEval.js`, `auroraRamp.js`, …)
  cannot use a Tailwind class, so its colours move into one module, `utils/palette.js`, named by
  role; F4 makes that module read the active theme.
- The guard (a rule in `controlsStandard.scan.js`, so it shares the allowlist mechanics) fails on a
  hex, `rgb()`, `hsl()` or `oklch()` literal anywhere in `frontend/src` except: token declarations
  in `index.css`, `utils/palette.js`, the Met Office level colours (`utils/warnings.js`), the heat
  ramp stops (`scoreRamp.js` until F3 moves them) and `src/test`. Comments are skipped. The
  allowlist starts empty.
- The F2a codemod and its script are deleted.
- `screen-spec.md` §3 C8 gains the colour rule.

**Tests that pin the old palette, for the F2 briefs:** `heatTokens`, `scoreRamp*` (F3's, not
F2's, unless a stop moves), `topicPalette*`, `authTokens`, `mastheadColours`, about 100
`toHaveClass('text-plex-…')`, `map-glance.spec.js:99`, `lens-collapse.spec.js:274`
(`rgb(224, 165, 66)`, `verdict-marginal`, unchanged unless F2b re-picks it).

## Owner decisions

Decided 2026-12-15 (D1, D2, D5, D8, D13; recommended by the Claude Design session and passed on
by the owner):

- **D1:** Fell as it is. No photographs, no light-driven band, no second typeface; the best
  window's glow carries the character.
- **D2:** the contrast replacements in the review log are accepted.
- **D5:** Appearance is stored per device (local storage), default Follow system. No migration.
- **D8:** Leave by keeps today's rule (`leaveBy.js`: the place's event time minus the drive minus
  `SETUP_MINUTES`). The button's sub-line keeps today's wording, "1 h 48 drive, arrive 08:01,
  20 min before sunrise" (`DECISIONS.md` D8 replaced the round-one "set up by"). Blue-hour arrival
  is a separate change.
- **D13:** Claude Design draws the unmocked states (quiet days, Lite upsells, the phone place
  sheet, Ask open) and the two 390 px fixes: Your places fades at its right edge to show it
  scrolls; Rating becomes one "Any rating ⌄" button that opens its three choices, so Drive and
  Rating fit one row at 390 px. That button changes §3 C5 (one of N is a segmented control) for
  this control: F5 amends C5 and `controlsStandard` with it.

Decided 2026-12-15, second round (Claude Design's `docs/design/fell-restyle/DECISIONS.md`,
which overrides the handoff's older prompt and README; drawings in `Fell States.html` §A to §L and
`screenshots/s-*.png`):

- **D3:** the heat stop table in `DECISIONS.md` (8 stops per theme). Planner-verified: dark
  luminance rises 0.040 to 0.650, light falls 0.810 to 0.109, every stop takes black or white text
  at 4.5:1 or better (tightest dark 3★ 4.83, light 4.3★ 4.85), nothing at or below 3★ is warm.
  5★ is the brightest stop in dark, so the bloom stays there.
- **D4:** delete the verdict colour scale (`STOPS_VERDICT`, the mode switch, its setting, tests).
- **D6:** bloom off in light mode.
- **D7:** the floating-items table in `DECISIONS.md`: one toolbar (Regions, List, Tide, Filters),
  the legend bar and one popover, the stepper pull-down ("Also this window"), the place panel,
  the header. The 4-day topic strip's cut is the one item awaiting the owner.
- **D9:** Sunrise and Sunset labels, "blue from / blue until" on desktop; home, away and
  no-postcode states; the phone popover in §B.
- **D10:** the Met Office credit stays under the warning row, in the map panel too.
- **D11:** "Zoom to it" on past windows only.
- **D12:** served fact rows kept; seven family icons; first watched row opens, else the first;
  phone month bar 46 px under the 69 px bar (a §4 row).
- **Day names:** one formatter everywhere (`DECISIONS.md` "Day names"; §A).
- **Phone lens:** Drive and Rating become two menu buttons on phones only; desktop keeps the
  segmented controls (amends C5 for the phone).

Planner notes for the build briefs:
- The legend popover draws the drive-time rings as a switch; §3 C5 says on/off is a chip with
  `aria-pressed`. F5 uses the chip, or amends C5 with the owner.
- The light ramp fades poor ratings into the pale basemap; F4's real-browser screenshot over Esri
  Light Gray checks 1★ markers stay findable.

- **4-day topic strip (owner, 2026-12-15): cut**, on two conditions F5 must meet in the same PR:
  each "Also this window" chip in the stepper pull-down turns its topic's map highlight on and off
  (the strip's toggle, so the phone keeps a route to every topic when the big-seas line hides the
  chips), and the big-seas chip's detail carries the high-water times with the jump to each
  high-water window (the strip's HW ticks). `MapTopicStrip`, its model, its storage keys, CSS,
  tests and guide text go with it.

All D1 to D13 are decided; nothing is waiting on the owner.

| | Decision | Blocks |
|---|---|---|
| D1 | Identity: keep Fell as is, or add one of a photograph in the place panel, a light-driven band, or a heading typeface | F2b |
| D2 | Accept the contrast replacements above (`#86826F`, `#4F6888`, `#9A5500`, borders, ring) | F2b |
| D3 | Sign off all 16 heat stops; keep or drop the bloom | F3 |
| D4 | Keep or delete the verdict ramp setting | F3 |
| D5 | Appearance stored per device (recommended) or per user on the server | F4 |
| D6 | Bloom off in light mode | F4 |
| D7 | The map chrome table (each floating item's destination) | F5 |
| D8 | Leave by: keep today's rule, or anchor on blue-hour start for sunrise (needs a served field) | F5 |
| D9 | Header light labels: sunrise and sunset times, or serve golden-hour start | F5 |
| D10 | The Met Office credit stays with the warning row | F5 |
| D11 | Keep "Zoom to it" on past windows | F5 |
| D12 | Further ahead: labelled facts need a backend field; month bar and list + detail amend §5 item 6 | F5 |
| D13 | A second Claude Design pass for the unmocked states and the 390 px clipping | F5 |
