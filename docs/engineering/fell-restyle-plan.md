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
| F1c | Middots between facts on This week, Ask, Find and the aurora banner, through one shared `Facts` component; the map view, header and Further ahead go to F5 (plan below) | F1 |
| F2a | Pure rename codemod of `plex-*` tokens, values unchanged, no role decided, zero visual change proven by computed styles; re-run on `main` just before merge | F1c |
| F2b | Fell dark values, roles split site by site (borders, coral, focus, pressed segments), surface-step cards, radii, the best-window ring | D1, D2 |
| F2c | Raw hex and rgb literals become tokens; the colour guard (excludes `src/test`, Met Office colours, ramp stops) | F2b |
| F3 | The dark heat ramp only, from a signed-off table of all 8 stops | D3, D4 |
| F4 | Light tokens, the light ramp, theme repaint keys, Esri light basemap, Appearance setting | D5, D6 |
| F5 | Layout: warning chip, map chrome table, place panel, Further ahead, header light times | D7 to D12, the second mock pass |
| F6 | Landing and guide, visual only; `landing/acknowledgements.html` credits Figtree, not Plex and Newsreader | F5 |
| F7 | Emails: `backend/src/main/resources/templates/*.html` and `fragments/email-brand.html` still load Plex and Newsreader, with uppercase mono labels and the coral kicker (found in F1's review); Figtree with a system fallback, sentence case, Fell colours | F2b |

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

**F2 plan (three lenses, 2026-12-15: codemod mechanics, colour and roles, phasing and gates)**
- Blockers, both confirmed in code and fixed above: coral also means sunset and rare/new, so it
  cannot fold into `danger`; `plex-border` is the only edge of the Find field and several chips, so
  mapping it to the hairline breaks SC 1.4.11. F2a now decides no roles; F2b splits by site.
- A rename can flip which Tailwind class wins (same-property utilities sort by name); pixels
  cannot see a misfiled `on`/`focus` split. F2a's proof is now a cascade-order diff, a
  computed-style diff on a paused clock, and a static focus check.
- The guard missed Tailwind's default palette (184 uses) and custom properties outside the theme
  blocks; whole-file exemptions did not fit the exact-count allowlist; the radius change breaks
  the scanner's own constants; the codemod rewrote historical plans and outlived its PR; the
  pinned-value test list was 5 of 31. All amended above.

## F1c plan (2026-12-15, amended after one review lens)

The prompt's rule: middots between facts ("08:11 · 2°C · 6.9 mph") become separate spans with a
gap; "·" stays only inside real prose. Inventory on `main`: about 300 non-comment source lines in
183 files carry "·", and about 1,150 test lines pin them; the backend serves some (`GlanceLine`,
`BriefingSlot`, `HotTopic`, `TideRunDay` …).

**In** (the surfaces F5 keeps; F1c changes rendering, not the utils' return shapes):
- Heat card: `windowFirstCards.js`, `heatstrip/HeatSkyRow.jsx:30`, `HeatEmptyCell.jsx:30`,
  `HeatQuietFold.jsx:32,41`, `HeatStripChange.jsx:42`, `HeatStripBeyond.jsx:31`,
  `bestReachLine.js:280` (a `title`: joins with ", ").
- This week: `WindowSpotCard`, `WindowSpotSheet`, `WindowGlanceLanesParts`, `LocationSheetRow`,
  `AreaSheet`, `LocationSheetSections.jsx:50` (the renderer of `locationSheet.js`'s
  `sheetMetaFacts`; `locationSheet.js` itself is shared with the map and keeps its shapes),
  `YourPlacesRow.jsx:301`, `watchedDates.js:256,335` and `WatchDateControl.jsx:37` (accessible
  names: ", "), `HourlyComfortTable.jsx:109`.
- Ask: `AskPickFacts`, `AskContextChips`, `AskAnswerFoot`, `AskEmptyState.jsx:29`,
  `AskDock.jsx:170`, `AskConversation.jsx:172`, `askModel.js:183`, `askPlan.js:55`.
- Find: `PlanSearch.jsx:374-384` only (delete the `aria-hidden` dot span, add the gap);
  `planSearch.js`'s `sub` strings are read only by tests and stay.
- Aurora and NLC: `AuroraBannerCard`, `AuroraBannerStrip.jsx:32,39`, `LiteAuroraBanner.jsx:130`,
  `NlcSightingBanner.jsx:93,130`, `AuroraFieldThumb.jsx:75`.

**Out, to F5** (F5 rebuilds them; its brief carries the same rule): the map view's panel, callout,
chrome, labels and peek (`MapPlaceBody`, `MapRegionPanel`, `MapWindowPanel`, `MapPhonePeek`,
`mapCallout.js`, `askPickChip.js`'s rank badge, whose width `mapLabelLayout.js:23,49` measures),
the topic strip (deleted), the masthead tick line, the phone lens (`WindowFirstLensBar.jsx`,
whose `84-98` regex splits on " · "), the origin line (`WindowFirstShell.jsx:2783`) and Further
ahead (`windowComingUpEntryModel.js`; `further-ahead.spec.js:34` stays).

**Out, kept:** Operations (dense admin meta lines, `planConflicts.js`, `traveldays/*`), served
backend strings, keyboard hints ("↑↓ move · ↵ open"), and phrases that read as one: "5★ ·
Sunset" ties the star to its window (`AreaSheet.jsx:96`: becomes "5★ sunset"), the aurora pills
(`auroraBannerModel.js:190,197`) and "Forecast · tonight" (`:312`) stay one phrase; "Dark sky 2 ·
dark" and "Coastal · the tide matters here" become prose with a comma. Each such call is listed
in the PR.

**How:** `components/shared/Facts.jsx` (`<Facts items={[…]} />`, PropTypes, falsy items dropped)
renders a flex row with a fixed 6 px gap and no font size, and puts `<span className="sr-only">, 
</span>` between items, so a fact run inside a button (`WindowSpotCard.jsx:72,196`,
`AreaSheet.jsx:79-96`, `LocationSheetRow.jsx:151,178`) keeps a pause in its accessible name and
tests match on ", ". The class is new (`wf-fact-row`); the dead `.wf-facts` block
(`index.css:10043-10070`, mono, no JSX user) is deleted. Tests change with their sites; no
assertion is deleted. No guard: "prose or facts" cannot be told apart by a scan. Gates as F1,
plus the E2E smoke.

## F2 plan (reviewed 2026-12-15)

Inventory taken on `main` at fac6399: 100 `--color-*` tokens in `index.css`. Non-test use of the
neutrals: `plex-text-secondary` 681, `plex-text` 526, `plex-text-muted` 396, `plex-border` 329,
`plex-gold` 269, `plex-border-light` 130, `plex-coral` 98, `plex-surface` 80, `plex-surface-light`
77, `plex-panel` 75, `plex-bg` 68, `plex-error` 45, `plex-ok` 22. Colour literals outside token
declarations: 310 in `index.css` (plus one in `components/NlcSightingBanner.css`) and 155 string
literals in 36 JS/JSX files (an AST count; comments such as `#803` excluded). A further 184 Tailwind
default-palette utilities (`text-red-400`, `bg-white`, `border-indigo-500`, …) in 31 files, and
`btn-primary`'s `@apply … text-gray-900` (`index.css:580`), are colour too.

**The rule the review taught:** an old token's name does not say its role. `plex-coral` is both
Operations failure and sunset, rare and new; `plex-border` is both a container hairline and the
only edge of the Find field and several chips; `plex-border-light` is both. So F2a renames
mechanically and decides nothing; every role call is made site by site in F2b, with a list in the
PR.

### F2a: rename only (zero visual change)

A codemod (`frontend/scripts/fell-rename-tokens.mjs`) rewrites names, never values. It is
idempotent; before merge it is re-run on the current `main` (F1 and F1c rewrite class strings by
hand, so a conflict is resolved by re-running, never by hand), and the script is deleted in the
same PR (the squash drops it; the PR body keeps its text). One prefix-agnostic pattern,
`(?<![a-z0-9])((--)?[a-z-]+-)?plex-<old>(?![a-z0-9-])`, longest name first, covers `--color-`,
every utility prefix (`inset-ring-`, `ring-offset-`, `to-`, `divide-`, `placeholder:` …), variants
and opacity modifiers. Scope: `frontend/src` (tests included), `frontend/index.html`,
`frontend/vite.config.js`, `landing/photocast.css` comments, `landing/README.md`,
`docs/engineering/reference/` and `docs/engineering/screen-spec.md`. Historical plans,
this plan and `docs/design/` are not rewritten.

| Old | New | Note |
|---|---|---|
| `plex-bg` | `bg` | |
| `plex-panel` | `panel` | |
| `plex-surface` | `surface` | |
| `plex-surface-light` | `chip` | |
| `plex-text` | `ink` | |
| `plex-text-secondary`, `panel-ink` | `ink-2` | identical values; `panel-ink`'s declaration (`index.css:56`) is deleted, not renamed |
| `plex-text-muted` | `ink-3` | the two scoped overrides (`index.css:1224`, `:14822`) become `--color-ink-3: var(--color-ink-2)` |
| `plex-text-faint` | `ink-4` | |
| `plex-gold` | `focus` where the use sits under a focus variant or selector (`focus:`, `focus-visible:`, `focus-within:`, `:focus*` rules, including `stroke` and `border-bottom-color` there, e.g. `SlowerScatter.jsx:152,161`, `DailySpendChart.jsx:336`, `DayStrip.jsx:31,33`, `index.css:11598`); `on` everywhere else | the one declaration at `index.css:36` becomes two, `--color-on` and `--color-focus`, same value. `.wf-search-row.on` (`index.css:11707`) is the keyboard cursor row: it takes `focus` |
| `plex-gold-light` | `on-hover` | |
| `plex-border`, `plex-border-light` | `line`, `line-2` | roles decided in F2b |
| `plex-coral`, `plex-coral-bright` | `coral`, `coral-2` | roles decided in F2b |
| `plex-error` | `danger` | |
| `plex-ok` | `ok` | stays apart from `verdict-go` (a form result is not a forecast verdict) |
| `plex-astro*`, `plex-aurora*`, `plex-dawn` | the same without `plex-` | |
| `--wf-yours`, `--wf-mast-edge` | `--color-yours` in the theme block; `var(--color-line)` | |

Also in F2a: `hover:bg-plex-bg-elevated` (`CycleBatches.jsx:89`, no token behind it) is deleted.
`fonts.js`'s `@fontsource/ibm-plex-*` imports are F1's to remove. The "no new name exists" check
excludes the two intended cases (`ink-2`, `focus`). Hand edits listed in the brief:
`mastheadColours.test.js:48-50,83` (bare `'color-plex-…'`), `AuthHeading.test.jsx:19`'s
alternation, `mapMobileCompactCascade.test.jsx:92,122` and `mapPlacePanelCascade.test.jsx:153`
(escaped `--wf-*` pins), `map-glance.spec.js:99`.

**Proof of zero change (pixels alone cannot prove it):**
1. *Cascade order.* Tailwind 4 orders same-property utilities by name, so a rename can change
   which of two classes wins (old `-muted` < `-secondary`, new `ink-2` < `ink-3`). A script diffs
   the two compiled stylesheets, lists every pair whose order flipped, and the brief shows no
   rendered element carries both (today all 9 in-string pairs are either/or ternaries).
2. *Computed styles.* With one explicit `E2E_FIXED_INSTANT` and `page.clock.pauseAt`, animations
   off, `document.fonts.ready`, the same web mode and machine, Sonnet dumps the computed colour
   properties of every element on This week, the map view, the location sheet and four
   Operations panels, desktop and 390 px, on `main` and on the branch: identical.
3. *The split.* A static check: every `focus` use sits under a focus variant or selector and no
   `on` use does. Then, in a scratch build, `--color-focus` set to magenta and the screens tabbed
   through.
4. A guard rule (in `controlsStandard.scan.js`, `src/test` included, its own fixtures excepted)
   fails on any of the renamed `plex-<old>` names.

F2a opens when no other UI PR is open and is re-run on `main` just before merge.

### F2b: Fell dark values and roles

**Values.**

| Token | Value | Measured (bg / surface / chip) |
|---|---|---|
| `bg` | `#0E141B` | |
| `surface` | `#172029` | |
| `chip` | `#1F2A36` | |
| `panel` | deleted: controls folded from it (`.wf-seg`, the `*-chip` classes, `.wf-rate-star`, `.wf-win-pill`, `-step`) go to `chip`, containers to `surface` | |
| `ink` | `#EDF2F7` | 16.43 / 14.62 / 12.92 |
| `ink-2` | `#A9B6C5` | |
| `ink-3` | `#93A1B2`; both scoped overrides deleted | 7.03 / 6.26 / 5.53 |
| `ink-4` | `#56657A`, decorative only; its text sites (`LocationListPane.jsx:42`, `SkyEvalView.jsx:254-255`, `FixturesTab.jsx:45`) move to `ink-3`; `DayCalendar.jsx:250` is a disabled cell | 3.12 / 2.77 / 2.45 |
| `on`, `on-ink`, `on-hover` | `#EDF2F7`, `#0E141B` (new), `#FFFFFF` | on-ink on on 16.43 |
| `focus` | `#8DB4FF` | 7.00 or better |
| `accent`, `go`, `go-ink` | `#F2A94B`, `#F2A94B`, `#1A1206` (new) | 9.30 / 8.28 / 7.31; go-ink on go 9.31 |
| `verdict-5`, `-4`, `-3` | `#FFB35C`, `#F3C27A`, `#C8D1DC` (new) | 8.22 or better |
| `line` | `#26323F` | 1.42 / 1.26 / 1.12 |
| `edge` | `#64768B` (new, D2) | 3.97 / 3.53 / 3.12 |
| `line-2` | deleted, its sites split (below) | |
| `danger`, `danger-2` | `#FF7B72`, `#FF9B94` | 7.34 / 6.53 / 5.77 |
| `ok` | `#6FCF97` | 9.74 / 8.66 / 7.66 |
| `sun` (new), `rare` (new) | `#F2A94B`; `rare` picked in the PR from the meteor/aurora family, not warm | |
| `yours`, `tide`, `topic-night-sky` | `#C9A0E8`, `#6CC3E0`, `#B8A4F0`; `tide-light`, `tide-pale` re-derived | |
| re-aliased to keep matching | `topic-coastal` and `badge-tide` follow `tide`; `nlc` and `astro` follow `topic-night-sky`; `topic-sun-moon` = `sun` (the design's "sun dates"; it overlaps "warmth means go" only in Further ahead, noted for the owner) | |
| `star-off` | `#6B7C90` (an unlit star must read: today 1.52 on surface) | 3.85 on surface |
| `heat-sea` | `#0B1016`; land and coast are F3's | |
| `ring-best`, `ring-best-glow` | `#F2A94B`, `rgba(242,169,75,.38)` | |
| `card-line` (new) | `transparent` in dark; F4 sets light's | |

Planner-picked (the README names none): `ink-4`, `line`, `on-hover`, `danger`, `danger-2`, `ok`,
`star-off`, `rare`, `card-line`. The owner may veto any in the PR.

**Roles, site by site** (each list goes in the PR):
- *Borders.* Every control's resting boundary (`line` or `line-2` today, or none until hover)
  takes `edge`: the Find field's bottom rule (`.wf-search-field`, `index.css:11573`),
  `AuroraSimulateModal.jsx:148,159`'s inputs, `.wf-yp-chip`, `.wf-jump-chip`,
  `.wf-filters-chip-btn`, `.wf-map-peek-btn`, the `DayDateBar` and `RunsTab` buttons, and the rest
  the scan finds. Cards take `card-line` (`.wf-sheet-card` among them, so no card border in
  dark). Panels, callouts, popovers and dividers (`.wf-callout`, `.wf-win-panel`,
  `.wf-bestbet-panel`, `.wf-legend-panel`, `.wf-filters-panel`, `.wf-search-panel`,
  `.wf-mast-menu-pop`, `.wf-place-panel` and `.wf-ask-dock-inner` left edges, `.wf-tick-sep`,
  `.wf-lane::before`, `.wf-loc-fact`, …) take `line`.
- *Coral.* Operations failure states (scheduler, runs, the users and travel remove buttons; about
  40) take `danger`. Sunset (`.wf-rail.pm` 1588, `.wf-hc-sun.pm` 2318, Ask's sunset badge 13349,
  `DayStrip.jsx:191-192`, `DayPicture.jsx:294-295`) takes `sun`. Rare and new
  (`.wf-jump-badge(-rare)` 1179, `.wf-cu-since(-rare)` 10401, `.wf-cu-new` 10670,
  `.wf-cu-ent-fresh` 10562) take `rare`. `badge-coral` follows its pair. `coral` and `coral-2` are
  then deleted.
- *Focus.* Other-coloured focus rings move to `focus`: `tide-light` ×7, `ink` ×4, `coral`,
  `close-to-home` (`.map-home-control`), `acc-ink`.
- *Pressed segments* (`.wf-seg-btn.on` 3314, `Segmented.jsx:36`, `Chips.jsx`) become a solid `on`
  fill with `on-ink` text, as drawn; `segment-active` and its gold tint are deleted.
- *Warm brand gold.* `home` / `close-to-home` (#C9A24B: Today's day header 1665, quiet-fold today
  1856, `.wf-cu-day-dn`) and the literal `rgba(201,162,75,…)` washes go cool, because warmth means
  go. The PR shows before and after for the owner.
- *Card verdicts.* The card's verdict word and wash (`.wf-hc-vd` 2503-2505, `.wf-hc.vg/.vm/.vp`
  2119-2129) stay green, amber and red in F2b, and the new `verdict-5/4/3` text tokens are not
  added until their consumer is. F3 moves the card to the star colours with the ramp; the
  green/amber/red words are a forecast verdict elsewhere too, so F3 lists each site.

F2b also:
- Gives cards the surface step: radius 16, `card-line`, no shadow in dark. Borders that carry
  meaning (focus, the selected place, the best window) stay.
- Sets radii: controls 12, cards 16, panels 18 (`--r-ctl`, new `--r-card`, `--r-panel`); updates
  the guard's `RADIUS_OK` and `RADIUS_SCALE_PX` (`controlsStandard.scan.js:13,20`) in the same
  PR; amends `screen-spec.md` §3 C1 (radius 8, "gold focus ring"), C4 ("Primary (gold …)",
  `border-light`), C7, and the Side-column scale (`--side-radius`, the field border "gold at
  .6" with its measured ratios).
- Draws the best window's 2 px ring and glow (the only card that glows) and its accent "Best this
  week" line.
- Re-measures every channel token kept by name on `bg`, `surface` and `chip` at its drawn size;
  marginal on chip today and fine only as graphics: `eclipse` 4.39, `sky-cloud-dark` 4.10,
  `run-other` 3.98, `verdict-standdown` 3.01 (fill only). `scheduler-repeating` and the other
  warm-tinted neutrals (`sky-track`, `picks-outline`, `outside-plate`) move to slate. `runbar-*`
  has no consumer and is deleted, as is any other token left without one.
- Sets `theme-color` to `#0E141B` in `frontend/index.html`; `landing/index.html:8` waits for F6.
- Updates `reference/map-tab.md:80,187` (bone outline and ring) and `landing/README.md:183,192`
  (bone values; the landing site itself is F6).
- Tests: the brief generates the list of tests that pin old values by grep (31 test files read
  `index.css` and assert a hex or rgb today), rather than trusting a hand list. A new token
  contrast test reads `index.css` and checks the measured column above (`ink-3` ≥ 4.5 on `chip`,
  `edge` ≥ 3 on all three, `ink-4` named decorative), reusing `authTokens.test.js`'s contrast
  helper rather than adding a fifth copy. A test asserts `panel`, `line-2`, `coral`, `coral-2`
  and the `ink-3` overrides are gone, and one pins `theme-color`. `npm run dup` before and after
  (the ceiling is 0.5%, measured 0.43%). The a11y advisory runs locally and the PR reports any
  `color-contrast` change.

### F2c: literals and the colour guard

- Each literal becomes a token, a `color-mix()` of tokens, or is deleted. So does each Tailwind
  default-palette utility and the `@apply … text-gray-900`. Named real colours in the brief:
  `WeatherIcons.jsx` strokes, `AccuracyChart.jsx:10`'s `POINT_HOLLOW_FILL = '#221A15'`.
- JS that paints a canvas or a Leaflet layer (`topicPalette.js`, `heatFieldDraw.js`, `skyEval.js`,
  `auroraRamp.js`, …) cannot use a class, so its colours move into one module, `utils/palette.js`,
  named by role; F4 makes it read the active theme. `auroraRamp.js:31-43`'s numeric RGB triplets
  move there too (a regex cannot see them).
- Two guard rules join `controlsStandard.scan.js`, sharing its exact-count allowlist:
  `colour-literal` (hex, `rgb()`, `hsl()`, `oklch()` in JS strings, templates, JSX attributes and
  CSS) and `tw-palette-colour` (default-palette utilities in JS strings and `@apply`, and named
  colours in CSS; `transparent`, `currentColor`, `inherit` allowed). `scanCss` allows
  `--color-*` declarations only inside the named theme blocks (`@theme`, `@theme static`, and
  from F4 the light block); every other custom-property literal counts.
- Exemptions are count-pinned allowlist entries with reasons, not whole-file passes: the Met
  Office colours in `utils/warnings.js`; `heatFieldKernel.js:358`'s `'#fff'` (an alpha mask, not
  a colour); `scoreRamp.js`'s stops, reason `F3:`. `compareToAllowlist`'s phase pattern
  (`/^U(\d+):/`) and `CURRENT_PHASE` extend to the F series so `F3:` entries expire when F3 lands.
  `utils/palette.js` is the one fixed exemption.
- Tests that the rules bite, in `controlsStandard.scan.test.js`: a literal in a comment is
  skipped, `fill="#fff"` counts, a template `rgba(` counts, `#manage` does not.
- `screen-spec.md` §3 C8 gains both rules.

## F3 plan (drafted and reviewed 2026-12-16)

Branches from `main` after F2b (#2252) and F2c. index.css line numbers are F2b's; re-grep after F2c.
**Split:** F3a (ramp, D4, bloom, guard) then F3b (verdict colours onto the ramp; `verdict-*` and
`badge-*` retired, a new `warn` token). One PR each; both use the `F3:` allowlist label.

### F3a: the ramp and the end of the verdict scale

**The ramp.**
- `scoreRamp.js:38-74`: `STOPS_VERDICT` deleted; `STOPS_TEMP` becomes `STOPS_DARK`, the 8 D3 stops,
  spacing unchanged: 1 `#2B3A4B`, 2.2 `#34495F`, 2.8 `#4F6177`, 3 `#6F7276`, 3.2 `#8A8472`, 3.9
  `#D98A3A`, 4.3 `#F0A656`, 5 `#FFC98E` (3 to 4.3 superseded by the 3★ warm amendment (owner, 2026-12-17) under Owner decisions, D3). The literals live in `utils/palette.js` (F2c's fixed
  exemption; F4 adds `STOPS_LIGHT` there); `scoreRamp.js` imports them. Module and stop docs
  rewritten (":57-63, do not brighten 5 past 4.3" is now false); `RAMP_MIN/MAX` read `STOPS_DARK`.
- Delete `MODE`, `DEFAULT_MODE`, `setMode`, `getMode`, `resolveMode`, `activeStops`,
  `activeStopRgb` (:129-197, :222-225); `rampRgb` and `rampGradientCss` read the one list.
- Consumers follow with no code change: heat field (`heatFieldKernel.js:15,179`), thumbnails
  (`heatThumbPaint.js`), legend bars (`MapView.jsx:1536-1541`, `MapLegendPanel.jsx:165-179`),
  markers (`MapLabelChips.jsx:112`, `mapLabelLayout.js:17,72`), swatches (`FiltersPopover.jsx:126`,
  `RegionsJump.jsx:220`, `WindowControlParts.jsx:239`, `MapWindowPanel.jsx:270`,
  `MapRegionPanel.jsx:284`, `mapPeekSheetModel.js:255`), badges (`windowFirstSpots.js:131-135`,
  `MapPlaceBody.jsx`), `ScoreBar.jsx:64`.
- Bloom (D3 keeps it, dark only): `MapHeatLayer.jsx:434` and `heatThumbPaint.js:148` drop
  `getMode()==='temp' &&`; `fieldBloomAllowed` stays; kernel note `heatFieldKernel.js:108-116`
  rewritten. The ember bloom `[255,138,66]` is additive over the new peach 5★: if screenshots show
  clipping to white or 4.3★ and 5★ flattening, lower `bloomA` first, then move the bloom toward
  `#FFC98E` (planner decides on screenshots; both shown in the PR).
- Thumbnail ground: `heatFieldDraw.js` plate → land `#1C2631`, coast stroke → `#3A4A5C` (through
  `palette.js`); `--color-heat-sea` unchanged. The live map's coast stroke (`MapHeatLayer.jsx:146`)
  stays for F4, with the basemap.
- `--color-heat-1..5` retuned to `rampHex(1..5)`: `#2B3A4B`, `#33475C`, `#6F7276`, `#DF9141`,
  `#FFC98E` (3★ warm amendment: 3 is now `#B0743A` and 4 `#EB9B45`).
- Unrated marker: its `edge` dot is about 1.1:1 against the then-3★ `#6F7276` (about 1.2:1 against the amendment's amber `#B0743A`), so it becomes a hollow ring
  (planner's pick; listed for the owner's veto in the PR).

**D4: delete the verdict scale, end to end. The setting is server-side** (`app_user.map_colour_scale`, V147).
- Frontend: the "Map colours" section and its wiring in `UserSettingsModal.jsx`;
  `utils/colourSaveQueue.js`; `settingsApi.js:72-76`; `useReaderSettings.js`; `App.jsx`; the
  `mapColourScale`/`colourMode` repaint key through `WindowFirstShell`, `WindowFirstMapPane`,
  `MapView`, `MapHeatLayer`, `MapCanvasLayers`, `WindowFirstHeatStrip`, `useHeatThumbFrames`,
  `heatStripProps` (F4 threads its theme key on the same paths).
- Backend: `PUT /api/user/settings/map-colours` (`UserSettingsController.java:137-147`),
  `MapColourPreferencesRequest`, the service method and javadocs citing it,
  `UserSettingsResponse.mapColourScale`, the `AppUserEntity` field, `AppUserRepository`'s scoped
  update, `HttpCachingConfig.java:61`. Tests: controller, service, repository;
  `HttpCachingConfigTest` keeps the path listed (a removed path must still never be cached);
  `UserSettingsRaceSequenceTest` re-points its racing writer to tide mode rather than losing the race.
- **Column kept and unmapped in F3**: prod's `ddl-auto: validate` ignores an unmapped column and the
  previous image still maps it, so dropping now would break rollback (V227/V228 precedent). A
  follow-up PR one release later drops it (`ALTER TABLE app_user DROP COLUMN IF EXISTS
  map_colour_scale`, a Testcontainers test, a `database-migrations.md` row). VARCHAR, so no
  `LocalH2EnumWidener` line. `platform.md:8` "nine settings columns" becomes eight.
- Guide (minimal, editorial guide first): `landing/guide/settings.html:33,56-57`,
  `reading-the-forecast.html:73`, `guide/index.html:46`.

**Guard.** F2c's `F3:` entries for `scoreRamp.js` are removed (the stops are in `palette.js`).

**Tests.** `scoreRamp.test.js`: the D3 table test (all 8 stops pinned; luminance strictly rising;
black or white at 4.5 or better on every stop; stops at or below 3 not warm: saturation ≤ 0.15 or
hue outside 15-60°); `setMode`, `getMode`, `resolveMode`, `STOPS_VERDICT`, `DEFAULT_MODE` not
exported. `heatTokens.test.js`: `heat-1..5` equal `rampHex(1..5)`. Delete
`MapViewColourScaleLive.test.jsx` and `colourSaveQueue.test.js`; rewrite the fixtures that pass
`mapColourScale`/`colourMode`. Bloom on regardless of the old mode; withheld for UNRATED windows.

### F3b: verdict colours onto the ramp

Every forecast-verdict site keys on the **served tier** (`data-verdict` / `data-tier`) and stays a
lookup. Never key on `bestRating`: a card can truthfully read "Poor, best spot 4★".

| Site | Today | F3b |
|---|---|---|
| Card word `.wf-hc-vd[data-verdict]` | badge go/maybe/poor | WORTH_IT `verdict-5`, MAYBE `verdict-3`, STAND_DOWN `ink-3` |
| Card washes `.wf-hc.vg/.vm/.vp` (+hover) | green/amber/red rgba | deleted; `verdictTint` and its test go |
| Pick card `.wf-hc.best`, `.also` | verdict-go border | `verdict-5` / `verdict-4` at 55% / 45% |
| Pick legend `.wf-hc-lg[data-pick]` | green literals | `verdict-5` / `verdict-4` |
| Window pill, panel, jump, peek, map pick rank, Ask `.wf-ask-sc` words | badge trio | as the card word |
| Fills: `.wf-win-pill` inset, `.wf-win-better`, `.wf-win-tick` | verdict trio | `heat-5`, `heat-3`, `heat-2` |
| `.wf-win-pick[data-pick]`, `.wf-win-better` text | badge-go / verdict-go | `verdict-5` / `verdict-4` |
| `.wf-hstrip-change b[data-tone]` | go / poor | up `verdict-4`, down `ink-2` |

Not verdicts, moved off the verdict tokens so those can be deleted: Operations and settings amber
(`verdict-marginal`, about 95 lines in 48 files) → new `warn` (measured ≥4.5 on bg, surface, chip);
health and masthead UP/DEGRADED/DOWN → `ok`/`warn`/`danger`; SunsetPlanner, AllModelsTable,
LaneCards greens → `ok`; Ask notice and the peek error dot → `danger`; Ask "Ready" → `ok`; aurora
channel `badge-go` → `aurora`; `.wf-map-screen-golden` → `sun`. Then delete `verdict-go/-marginal/
-standdown`, `badge-go(-hover)/-maybe/-poor` and their pointer comments.

**Contrast.** Text sits on a stop only in whole-star badges; `readableInkOn` picks white for 1-3★
(3★ 4.83) and `on-ink` for 4★ (about 7.1) and 5★ (about 13). Ramp colours are never text.
`verdict-5/4/3` are 8.2 or better on bg, surface and chip. Region labels over a 5★ field are
measured in the screenshot pass; the halo is raised if below 4.5.

**Tests.** `heatCardView.test.js`: each served tier gives its token; UNRATED and AWAY stay `ink-2`.
`tokenContrast.test.js` gains `verdict-5/4/3` and `warn`, and the retired-token list gains the
verdict and badge names.

### Both
- **Docs:** `map-tab.md` (bloom no longer "temperature-mode"; ramp words), `plan-tab.md`,
  `api-endpoints.md` (map-colours gone), `platform.md`, `database-migrations.md` (V147 unmapped),
  `architecture-decisions.md` (the served-tier rule for verdict colour), `screen-spec.md` §3 C7 and
  the settings dialog. Changelog entry per PR.
- **Out:** the light ramp, theme key, bloom-off-in-light (F4); `auroraRamp.js`; `MastheadLight`'s
  gold (F2c/F5); `verdictWord.js` thresholds; dropping the column (follow-up).
- **Proof:** screenshots on a paused clock at 1440 and 390, before and after: This week (a WORTH_IT,
  a MAYBE and a Poor card; the best-week ring), the map with a 5★ region (bloom, label, callout
  badge), the legend bar and popover, the filter dots.
- **Risks:** 1★ to 2.2★ nearly match slate land (intended; the number carries the value, SC 1.4.1;
  noted in the PR). No served value is changed or re-derived.

### F3 review amendments (2026-12-16, one lens: backend and data, colour and meaning)

These override the draft above where they disagree.

1. **`utils/colourSaveQueue.js` is shared**: `useReaderSettings.js` queues `saveTideMode` through
   it. F3a renames it `settingSaveQueue.js` with neutral names, deletes only `colourAfterRead`
   (used only by `UserSettingsModal.jsx:267`) and keeps its test, re-pointed.
2. **F3b declares `--color-verdict-5/-4/-3`** (`#FFB35C`, `#F3C27A`, `#C8D1DC`) in the static
   block; they do not exist on F2b. F4's light values: `#A14A0A`, `#94580E`, `#4A5A6D`.
3. **The retired-token guard lists exact names** (never a `verdict-*` or `badge-*` prefix: `verdict-5/4/3`
   and `badge-rare/-tide/-nlc/-snow/-eclipse` stay) and scans `frontend/src` JS/JSX as well as CSS,
   so `text-verdict-marginal` and `bg-verdict-marginal/10` (e.g. `TideStatsPanel.jsx:65`) cannot
   survive as dead classes.
4. **`verdict-marginal` is split site by site, like F2b's coral**, not bucketed. The new token is
   `caution` (not `warn`, which collides with the Met Office `data-warn` vocabulary and
   `utils/warnings.js`'s `#ff9900`); its value is measured ≥4.5:1 on bg, surface and chip and kept
   clear of `ring-best`. Rules: Operations and admin attention states → `caution`; sunlight → `sun`
   (`.wf-tide-strip-sun-label`); tide high-water lines and the king marker (`TideUpsell.jsx:33-73`,
   `MapTideStripParts.jsx:67,72`, `TideRangeBar.jsx:96`) → `topic-marker`; user-surface sites
   (`.wf-lens-count--verdict b`, `.wf-lens-stick`, `.wf-search-cl.on-outside`, `.wf-rate-status i`,
   `.wf-land-pick`, `SubRegionPickerParts.jsx:99,174`) each get a role in the PR's site table, and
   none stays amber unless it means caution (warm on a user surface now reads as "good light").
5. **The card word follows the drawing** (`Fell Screens.html:93`): the tier decides whether it is
   coloured; WORTH_IT takes `verdict-5` when the served whole-star `bestRating` is 5 and
   `verdict-4` otherwise. Both are lookups on served fields, nothing is re-derived. MAYBE
   `verdict-3`, STAND_DOWN `ink-3`, UNRATED, AWAITING and AWAY `ink-2` (an explicit-arm test for
   each). The three greys differ only by word; said in the PR.
6. **Fills keep their meaning**: STAND_DOWN ticks and inset bars use `ink-3` (`heat-2` is 1.5:1 on
   chip and reads as no tier); a tinted pill keeps its `edge` border (a `heat-3` mix sits below
   `edge`); `.wf-hc.best` and `.also` lose their coloured border (`card-line`), so the best-week ring
   stays the only ringed card and the notch label carries the pick.
7. **F3a and F3b ship in the same release.** F3a's PR body asks the owner not to cut a release
   until F3b has merged (in between, cards show the old green/amber/red washes over the new ramp).
8. **The test list is generated by grep** (about 34 files reference `getMode`, `setMode`,
   `colourMode` or `mapColourScale`), not the draft's hand list.
9. **Stale docs**: Javadoc at `AppUserEntity.java:190`, `AppUserRepository.java:105,591`,
   `MapTideModeRequest.java:7`, `UserSettingsService.java:559-616`, `UserSettingsResponse.java:32`;
   `WindowFirstHeatStrip.jsx:63` (re-exports `verdictTint`), `auroraRamp.js:6`, index.css notes.
10. **The unrated hollow ring** applies in `MapLabelChips.jsx:112`, `mapLabelLayout.js` and the
    legend's "Not scored yet" key alike, and stays distinct from the Lite gated dot.

11. **`caution` already exists from F2c** (added there at `verdict-marginal`'s value for the error and
    warning sites F2c touched; error borders moved to `danger`). F3b re-measures its value and
    splits only the remaining `verdict-marginal` sites.

Checked sound: V147's column is nullable with no default, so inserts work with it unmapped; nothing
else reads it; an old bundle's PUT fails into the dialog's error line; the 8 stops match D3.

### F3b as built (planner deviation after the build review, 2026-12-16)

Overrides amendments 2, 5 and 6 above where they disagree. Review found the 5★ lift mixed an
in-reach word with an out-of-reach star, differed across surfaces, was absent for Lite and measured
1.08:1; caution sat 1.12:1 from verdict-4; and the fills inverted salience. So:
- **One token per served tier, on every surface** (card, pill, panels, jump, peeks, map pick rank,
  Ask): WORTH_IT `verdict-5`, MAYBE `verdict-4`, STAND_DOWN `ink-3`, UNRATED/AWAITING/AWAY `ink-2`.
  `verdictWordTone` takes no star; `verdict-3` is retired. `verdictToneSurfaces.test.js` pins it.
- **Fills:** WORTH_IT `heat-5`, MAYBE `heat-4`, STAND_DOWN `ink-4`; the pill keeps its `edge` border.
- **`caution` `#E8E24A`** (lemon): CIEDE2000 ≥15 from verdict-5, verdict-4, sun, ring-best and
  danger, tested (`colourDelta.js`); ≥4.5:1 with its washes.

## F4 plan (drafted and reviewed 2026-12-16)

Branches from `main` after F3b. Line numbers are from main at cd1ea421 or F3a's branch; re-grep.
**Split:** F4a, plumbing with no visible change (theme store, theme-keyed palette and ramp, repaint
through `useTheme`); then F4b, the visible light theme. F4a has no release constraint.

### F4a: theme-keyed palette and ramp (dark identical)

- **Store:** `utils/appearance.js` + `hooks/useTheme.js` (`useSyncExternalStore`). Preference
  `'system'|'dark'|'light'` in localStorage `photocast.appearance` (fail-soft like
  `mapFilterStorage.js`; logout keeps it: it is the device's). Resolved `light` only for light, or
  system + `(prefers-color-scheme: light)`; everything else dark, so jsdom (`matches:false`) stays
  dark. Listeners: `matchMedia` change (under system only), `storage` (other tabs), `setAppearance`.
  First value from `document.documentElement.dataset.theme` (nothing sets it until F4b).
- **palette.js:** themed values under `PALETTE = {dark, light}` via frozen `paletteFor(theme)` (one
  stable object per theme): the `HEAT_*` set, `mapCoastStroke`, `MAP_RING_STROKE`, `VIEWLINE_LIVE`,
  `LIGHT_RULE_COLOURS`, `TOPIC_SWATCH`/`TOPIC_BIG_SEAS`, the aurora set; light = dark placeholders
  until F4b. `bloom`: `HEAT_BLOOM_RGB` in dark, `null` in light (D6); hosts bloom only when
  `bloomAllowed && palette.bloom`. Theme-invariant: `BADGE_INK_*`, sunrise/sunset lines,
  `VIEWLINE_FORECAST`.
- **scoreRamp.js:** `STOPS_LIGHT` (D3's 8 light stops, `#B3C3D5` … `#C43E10`, the blend 2026-12-21; the three stops below 3★ were retuned 2026-12-19 from `#E4E9EF` / `#D0D8E1` / `#B8C2CC` to `#B3C3D5` / `#9DB0C5` / `#8799B1` so a poor region reads as visible cool blue-grey, each at least ΔE2000 6 from both the thumbnail land plate `#EEEFF0` (at the thumbnail's field alpha) and the live map's Esri Light Gray land, taken as `#E3E3E1`) beside `STOPS_DARK` in
  palette.js. `rampHex`/`rampRgb`/`rampGradientCss` are replaced by memoised `rampFor(theme)` →
  `{hex, rgb, gradientCss, min, max}`; the old exports are deleted (no shims), so a missed site fails
  at import, never silently dark.
- **Repaint:** no prop chain; each paint site calls `useTheme()` and puts `paletteFor`/`rampFor`
  objects in its effect deps: `MapHeatLayer` (`opts.ramp`, coast and ring), `useHeatThumbFrames` /
  `heatThumbPaint` (`drawGeoOn` opts; masks and contours take the palette as an argument), the DOM
  ramp users (`ScoreBar`, `FiltersPopover`, `MapLegendPanel`, `MapView`, `MapPlaceBody`,
  `MapRegionPanel`, `MapWindowPanel`, `RegionsJump`, `WindowControlParts`), `MapCanvasLayers` →
  labels, utils take the ramp as a parameter (`spotBadgeStyle`, `mapPeekSheetModel`,
  `mapLabelLayout` loses its default), `AuroraViewlineOverlay`, `AuroraFieldThumb`,
  `MapTopicRings`/`topicPalette`, `MastheadLight`.
- **Tests:** D3 light table (8 stops pinned, luminance strictly falling, black or white ≥4.5 on each,
  ≤3★ not warm); `rampFor('dark')` byte-equal to F3a (existing pins unchanged); `useTheme` 3×2
  matrix, media listener only under system, `storage` event; per painter, a light rerender repaints
  and light takes no bloom; a guard that only the painters import `HEAT_*`/`STOPS_*`.

### F4b: the light theme

- **Selector:** one unlayered block `:root[data-theme="light"] { color-scheme: light; --color-…; }`
  after `@theme static`; `:root` gains `color-scheme: dark` (native scrollbars and controls; listed).
  No `prefers-color-scheme` twin (a second copy of ~130 tokens): the boot script resolves Follow
  system and always writes `data-theme`. Tailwind emits tokens as `var()`, so `/opacity` mixes and
  aliases follow. Non-colour per-theme values are custom properties in the same block
  (`--shadow-card`: none in dark, README's slate shadow in light; the light glow;
  `--basemap-filter`, `--basemap-ref-filter`). No component rule ever gets a `[data-theme]` selector.
- **No flash:** an inline classic `<script>` first in `index.html`'s `<head>`: read, resolve, set
  `dataset.theme` and `meta[name=theme-color]` (`#0E141B` / `#F2F5F8`), try/catch → dark. CSP hash in
  `nginx.conf:105` (the `nomodule` precedent) and `nginx.spec.js`. Inline rather than an external
  `theme-boot.js` (the review log's idea): no render-blocking request, and it is precached with
  `index.html`, where a `public/` file is not (offline cold start would go dark). The store updates
  the meta on change. Manifest `theme_color`/`background_color` (`vite.config.js:59-60`, still
  `#181210`) become `#0E141B` (fixed earlier if F3a takes it).
- **Light values** (each measured on bg, surface, chip; text ≥4.5, graphic ≥3): bg `#F2F5F8`, surface
  `#FFFFFF`, chip `#E5EAF0`; ink `#132030`, ink-2 `#4A5A6D`, ink-3 `#5A697B`; on `#132030`, on-ink
  `#FFFFFF`; focus `#2A64D6`; accent `#9A5208`; verdict-5/4/3 `#A14A0A` `#94580E` `#4A5A6D`; yours
  `#7A4FB5`; tide `#0B6F93`; topic-night-sky `#5B47B0`; edge `#6F8095`; **ring-best `#B86E12` and sun
  `#9A5500` (D2's contrast replacements, which the owner accepted; README's `#F2A94B`/`#A85D00` fail)**;
  heat-sea `#DBE4EE`, land `#EEEFF0` (was `#B9C5D2` until 2026-12-19, lightened toward the live map's land so the thumbnail's low stops stay visible), coast `#8A9BB0`; heat-1..5 = light `rampHex(1..5)`;
  topic-aurora `#1D7A4C`, topic-air `#2F6683`, topic-dust `#8A6420` (nudged where used as text);
  masthead blue/gold `#2A5BB8` / `#9A5208`.
- **Planner picks** (measured, listed in the PR for veto): ink-4, on-hover, line (`#D6DDE6`),
  card-line transparent (the shadow separates cards), danger, danger-2, ok, caution, rare, badge-rare,
  nudge, away, home and close-to-home, dawn, astro-bright, tide-light/-pale, standdown-ink ×3, star,
  star-off, star-selected-bg, snow, topic-marker, topic-eclipse, badge-nlc/-snow/-eclipse,
  eclipse-ink, tone-*, outside-*, picks-*, heat-sea-top, sky-*, wx-*. Operations series (run-*,
  test-*, scheduler-*, model-*, skyeval-version): same hue and chroma, oklch L lowered until ≥3:1 on
  surface. `wash` becomes dark ink in light (hover darkens); `shade`, `scrim`, `plate`, `hatch-plate`
  tuned on screenshots. Map topic swatches re-picked for light under the colour-blind separation test.
- **Contrast tests:** `tokenContrast.test.js`'s `token()` takes a theme; every describe runs
  `describe.each(['dark','light'])`; a completeness test requires each colour token to be an alias,
  declared in the light block, or on a short named invariant list (`go`, `go-ink`, `shade`).
  `heatTokens.test.js` per theme; the theme-color test checks the boot script against `bg`.
- **Guard:** `withoutThemeBlocks` also opens on exactly `:root[data-theme="light"] {`; a new rule
  `light-block-content` allows only `--color-*`, `--shadow-*`, `--basemap-*` and `color-scheme`
  there; `[data-theme` selectors outside `index.css` count (allowlist 0). Fixtures for both;
  `screen-spec.md` §3 C7/C8.
- **Basemap** (`MapCanvasLayers.jsx:199-238`): light uses `World_Light_Gray_Base` and
  `World_Light_Gray_Reference` (same host; CSP and the smoke `TILE_PREFIX` already cover it; same
  attribution). `key={theme}` on each `TileLayer` (react-leaflet never updates `className`).
  `.wf-basemap-warm`/`-ref` read `var(--basemap-filter)`: dark keeps today's filter, light starts at
  `saturate(.4)` with no sepia. Both themes pinned in `basemapDressCascade.test.jsx` and
  `MapViewBasemapDress.test.jsx`. 1★ findability: light 1★ is ~1.0:1 on light grey, so ramp marks
  (map chips, filter dots, region swatches) get `--color-mark-rim` (transparent dark, ~`#8A9BB0`
  light); decided on real screenshots over Light Gray at zoom 7, 9 and 12.
- **Appearance setting:** first section of `UserSettingsModal`, above Profile and outside the
  settings-fetch gate (works when the fetch fails); `data/Segmented.jsx` with Follow system, Dark,
  Light (§3 C5); `data-testid="settings-appearance"`; applies instantly; no API, no DB (D5), so no
  ETag or personal-data path.
- **Out:** landing and the guide's Light and dark text (F6), emails (F7), the masthead light-strip
  rebuild (F5; F4 gives its colours a light twin only).
- **Tests and gates:** the five frontend commands and the smoke; a boot-script test (extract the
  inline body, run it in jsdom over the 3×2 cases, agree with `appearance.js`, set the meta); a
  no-flash smoke spec (delay `/assets/*.js` 1.5 s, `colorScheme:'light'`, body background is
  `rgb(242, 245, 248)` before the bundle; stored `'dark'` wins). Playwright defaults to light, so
  `playwright.smoke.config.js` pins `colorScheme:'dark'` (keeps `lens-collapse.spec.js:274`'s colour
  assertion valid); the a11y config gains light desktop and phone projects; `guide-shots` pins dark
  until F6. Screenshots on a paused clock at 1440 and 390, dark and light (dark unchanged vs F3b):
  This week, the map with a 5★ region and 1★ markers over Light Gray, legend and filter dots,
  settings, Operations Runs and Sky Eval charts, the auth page, a live theme switch with the map open.
  Docs: `map-tab.md` (basemap per theme, bloom dark-only), `platform.md` (Appearance per device),
  `screen-spec.md` §3 C7; a changelog entry per PR.
- **Risks:** dark-tuned `shade` alphas may look heavy in light (fix on screenshots, never a second
  rule set); `transition-colors` animates the switch (accept, or suppress for one frame); a pruned
  `@theme` token's light override is harmless, but the completeness test reads `@theme static` too.

**Open for the owner (planner defaults in brackets):** the aurora field, banner and viewline in
light have no drawing [keep the dark aurora ramp, a night feature, unless Claude Design draws one];
the dark basemap's sepia "warm" filter contradicts "warmth means go" [keep in dark, light has none].

### F4 review amendments (2026-12-16, one lens over the whole plan)

These override the draft above where they disagree.

1. **F4a really is dark-only.** `STOPS_LIGHT` lands in F4a, but `rampFor('light')` and
   `paletteFor('light')` return the dark values until F4b, and F4a's resolved theme is hard-wired
   `'dark'` (one constant F4b deletes). Without this a system-light reader would get the light ramp
   on dark chrome in F4a.
2. **One source of truth:** the store resolves the theme and writes `dataset.theme` and the
   theme-color meta on every change (`setAppearance`, the media listener under system, `storage`).
   The boot script only paints before React; a blocked boot script (stale CSP hash) still ends right
   once the bundle runs.
3. **Every repaint site, by grep** (21 source importers of `scoreRamp`, 16 tests), including the
   draft's misses: `heatFieldKernel.js:15,178` (the `opts.ramp || rampRgb` default goes, so a missed
   host fails loudly), `LocationSheetRow.jsx:30` and `WindowSpotCard.jsx:68` (`spotBadgeStyle`),
   `MapView.jsx:1522`'s `rampGradientCss()` in a model. `RAMP_MIN`/`RAMP_MAX` stay theme-invariant
   exports (`windowFirstSpread.js`).
4. **No palette value frozen at module load**: remove every `||` default and module-level alias
   (`heatFieldContours.js:52-53`, `heatFieldMasks.js:31,195-197`, `heatFieldDraw.js:101,105,120`,
   `auroraBannerModel.js:27-29`, `topicPalette.js:19,27`); topic colours thread through the model
   builders (`mapTopics.js:259,498`, `fourDayTiles.js:188`) and their memo deps. Themed list gains
   `LIGHT_GOLDEN`, `LIGHT_RULE_DIM`, `VIEWLINE_THUMB`, `TOPIC_FALLBACK`. The guard becomes: nothing
   outside `palette.js` and the painters reads a themed constant by name.
5. **Aurora in light** (owner question; planner default: keep the dark aurora ramp and plate, a night
   feature): the injected aurora bloom (`MapHeatLayer.jsx:429-431`, additive) is OFF in light with
   the heat bloom (D6's reasoning: additive light over a pale map clips); the completeness test's
   invariant list names the `aurora-*` tokens if they stay dark.
   **Owner (2026-12-16): "getting a notification that the northern lights will be active is
   important."** So the light theme must not weaken the alert: F4b keeps the aurora banner
   (`AuroraBannerCard`/`Strip`, `LiteAuroraBanner`, `NlcSightingBanner`) on its dark plate, which
   stands out more on a light page, not less; F4b's proof adds light-theme screenshots at 1440 and
   390 of a live aurora alert (simulation, local only) on This week and the map, the banner text
   measured ≥4.5:1 on the plate, and the a11y light projects cover it. The banner's position,
   order and wording do not change in either theme. Aurora emails (F7) and alert delivery do not
   depend on the theme at all. A drawn light aurora stays open for Claude Design; not blocking.
6. **Basemap without remount:** react-leaflet 5's `TileLayer` calls `setUrl` on a changed `url`;
   `className` stays constant and the filter is `var(--basemap-filter)`, so no `key={theme}`. Explicit
   `zIndex` on base and reference layers anyway.
7. **Playwright:** `colorScheme:'dark'` goes in the smoke config's top-level `use` (the a11y config
   spreads it; its new light projects override); also pin `playwright.config.js` and the
   `scripts/measurements/*/measure.mjs` launchers.
8. **Light values for every token**, including the draft's gaps: `ring-best-glow` (recomputed for
   `#B86E12`), `scrim-cool`, `away-2`, `nudge-2`, `legend-best/-also` (if F3b kept them),
   `close-to-home-light`, `aurora-plate(-edge)`, `aurora-ramp-1..3`, `aurora-bright/-strong(-bright)`.
   The completeness test scans both `@theme` blocks.
9. **Accepted:** Tailwind 4's literal fallback for `/opacity` utilities before `@supports
   (color-mix)` keeps dark alpha mixes on browsers without `color-mix` (Safari < 16.2).
10. **Already done:** the manifest and theme-color are `#0E141B` on main (F3a); drop that bullet.
11. **Settings:** the Appearance section sits outside the `loading ? … : settings ?` ternary
    (`UserSettingsModal.jsx:627`); update the initial-focus tests. Lite reaches the dialog; logged-out
    readers follow the system setting (acceptable); logout keeps `photocast.appearance`.
12. **Boot hash in CI:** `vite preview` sends no CSP, so the no-flash spec only proves the hash under
    CI's `E2E_WEB=nginx`; `nginx.spec.js` extracts the boot script by its own marker beside the
    `nomodule` one.

Checked sound: Vite leaves classic inline scripts untouched and injects the entry after them; only
nginx sends a CSP; `**/*.html` is precached with its headers; the repaint-by-deps approach has a
precedent (the aurora ramp) and no colour-dependent module caches exist; `readableInkOn` handles the
inverted light ramp.

### F4b: aurora in light (Claude Design handoff 2026-12-16, reviewed by the planner)

Source: `docs/design/aurora-light/` (README, drawings, screenshots, and the `measure/` scripts behind
every number). This replaces amendment 5's planner default (dark ramp in light). Re-ran
`measure/check.py` on the five light stops: all pass (L\* falls under normal, deuteranopia and
protanopia; ≥19.4 ΔE76 from every warm token; ≥29 from `#8E86D6`; white pin text ≥4.91:1).

**Adopted as drawn**
1. **The banner is a dark island** (card, strip, Lite, NLC sighting): the plate stays `#241F33` in
   light (14.6:1 on the page, the loudest object on This week). Inside it every `aurora-*` token and
   the ink tokens resolve to their dark values, by one CSS block scoped to the banner roots. That
   block is a second sanctioned place for theme overrides, so amendment 8's `light-block-content`
   guard and the `[data-theme` allowlist name it explicitly (one entry, its selector list pinned by a
   test); the completeness test reads it. Light separates the plate with the drawn shadow, not the
   edge. JS colour consumers inside the banner (`auroraBannerModel`, `AuroraFieldThumb`) take the
   dark set from `palette.js` whatever the theme: `paletteFor` gains an `auroraBanner` group that is
   theme-invariant, so nothing reads `AURORA_STRONG`/`AURORA_MODERATE` through the themed path.
2. **Breath in light** = a 4 px ring in light `aurora` `#004C34` at 55% peak, same 3.2 s timing, off
   under `prefers-reduced-motion` (`.wf-aurora-breathe`). Moderate vs strong stays told apart by the
   word, the 62%/92% lit edge, the Kp meter and the breath.
3. **Light ramp** `#5A7486 #206776 #005A56 #004C34 #003410` (more ink = more aurora), as
   `aurora-ramp-1..3`, `aurora`, `aurora-strong` light values; `aurora-bright` `#00683F`,
   `aurora-strong-bright` `#003D17` for text on light surfaces (the window control's aurora chip).
   `readableInkOn` picks white on every stop. Pins get a 2 px white ring.
4. **No bloom in light** (already amendment 5).
5. **Viewlines in light:** dark core on a 6 px white casing; live `#132030` solid 2.5 px, forecast
   `#4A5A6D` dashed 9/6 2.5 px; the thumbnail (inside the island) cream `#EDF2F7` dashed 4/3. No
   amber in light.
6. **Tests** (the light twin of the dark ramp's): L\* strictly decreasing under the three visions;
   white text ≥4.5:1 on every stop; ≥10 ΔE76 from every warm token and `#8E86D6` under the three
   visions; viewline core ≥3:1 on the basemap and casing ≥3:1 on every stop; the island resolves
   dark tokens in light (a computed-style test on the banner root under `data-theme="light"`).

**Not adopted: "paint the light field core opaque".** The handoff's 1★ ≥3:1 against the basemap holds
only at full opacity. The kernel never paints that: peak alpha is 206/255 × 0.92 layer opacity ≈ 0.74,
times coverage `1 − e^(−w/1.15)` (≈0.58 for a lone place), and alpha also carries uncertainty
(`aMax × (1 − 0.34·unc)`). Measured with the estimated basemap: 1★ is 2.55:1 on land and 2.32:1 on
sea at full coverage, and about 1.6:1 at a lone place. Making the core opaque would remove the
coverage clamp ("empty ground stays empty") and the confidence signal, and would change the field's
shape for every aurora night. Instead, as for the score ramp (`mark-rim`), **1★ findability rides the
pins**: the 1★ pin fill `#5A7486` with its white ring clears 3:1 on both land and sea, and the field
stays a soft wash. The test list drops "1★ field ≥3:1"; it asserts the pin fill instead.

**Must happen before F4b merges: sample the real basemap.** Land `#E3E3E1` and sea `#CED5DA` are
Claude Design's estimates; this session's request to fetch Esri tiles was refused. Sample World Light
Gray Base at zoom 7, 9 and 12 over northern England and Scotland (a real browser, or this
environment once the owner allows the call), pin the sampled values in the tests, and re-run
`measure/check.py`; if the darker of the two has luminance below 0.592, darken `aurora-ramp-1`.

**Drawing artefact, not a decision:** the zoom 7 drawing puts a pin and the forecast line over the
"Home" label. The map's label layout owns that; F4b's screenshots check the label clears both.

**Dark proposals (planner defaults, listed in the F4b PR for the owner's veto)**
- D2, **adopt**: a 5 px `#0E141B` casing under the dark live viewline. Cream on the 5★ green field is
  1.12:1, so today the line vanishes where the aurora is strongest. A measured contrast failure.
- D1, **adopt**: the dark forecast viewline (`#FF9900`) and the thumbnail stroke (`#E0A542`) become
  cream `#EDF2F7`, dashed for forecast. Fell reserves warmth for "worth going"; the dash already tells
  forecast from live.
- D3, **skip**: dark 1★/2★ at 5.4 ΔE under deuteranopia; the two lowest aurora scores matter least.

### F4b: aurora "lit" addendum (Claude Design v2, 2026-12-16; supersedes parts of the section above)

Source: `docs/design/aurora-light/ADDENDUM-lit.md`, `Aurora Lit.html`, `screenshots/lit-*.png`. The owner
told Claude Design the light ramp was "a little bland, it's not lighting up my screen how it can light
up the night sky". This replaces the light ramp (item 3, map part), the light viewlines (item 5), the
"not adopted: opaque core" note and the basemap-sampling gate above: none apply once the map is a night
island. The banner (items 1, 2), the light chip/text values and the tests for those stand.

**A. The aurora map is a night island (adopt).** While the map shows an aurora window, the map surface
renders dark in both themes: the dark basemap and dark `--basemap-filter`, and every painter inside the
map (heat field, bloom, viewlines, pins, place chips and labels, topic markers, the Leaflet reference
layer) takes the dark palette. The toolbar, legend, panels, peek sheet and header stay in the page
theme. Implementation: one derived value, `mapSurfaceTheme = auroraWindow ? 'dark' : theme`, threaded
to the basemap and to `paletteFor`/`rampFor` for the map's painters only (amendment 3's repaint sites,
map side), plus a scoped token block on the map pane (`MAP_PANE_SELECTOR`) for CSS-drawn map chrome,
counted on amendment 8's allowlist beside the banner block. No-data follows the dark rule (unrated
omitted). Entering or leaving an aurora window in light swaps the basemap (a tile reload; accepted).
Tests: under `data-theme="light"` an aurora window paints with dark ramp and dark basemap URL, a
sunrise window with light; the page chrome stays light in both.

**B. A brighter aurora ramp (adopt in both themes, owner veto in the F4b PR).** `#3A4670 #245E80
#14968A #23E3B2 #C2FFEC`; luminance strictly rises. Verified with the handoff's script: today's 4★ and
5★ (`#3AC884`, `#76FFA0`) sit 8.5 and 8.7 ΔE76 from the score ramp's peach `#FFC98E` under CVD, below
the repo's floor of 10; the new stops are ≥16.0. 3★ now takes dark ink (5.08:1), which `readableInkOn`
already handles; the stop-3 AA deviation note in `auroraRamp.js` is rewritten. `--color-aurora`/
`-strong` dark values follow only where they are ramp stops; the banner's text tokens keep their
measured values unless the rendered banner proves otherwise. Bloom: `rgb(60,240,190)`, gate 4★, a
30 px blur at 60% plus a 6 px core at 35%. The kernel's bloom is one pass today, so this is a
two-pass aurora-only bloom option (`opts.bloomPasses`); the shared kernel's 3★ gate rule is unchanged.
Test the 5★ core does not clip to white (sampled pixel).

**C. Viewlines on the island (adopt):** cream `#EDF2F7` cores, live solid and forecast dashed 9/6, on a
6 px `#0E141B` casing; no amber. This is D1 and D2 above, now in both themes.

**D. The banner's curtain (adopt):** a faint aurora curtain along the plate's top edge (radial washes
in the ramp's top colours, thin vertical rays, faded by 96 px); half strength for moderate; a 12 s ray
drift only on a live strong alert, gated with today's breath and off under `prefers-reduced-motion`.
CSS gradients only (CSP-safe, no image). Measured worst case over the curtain: pill text 5.08:1,
when-line 5.56:1, title 13.2:1; a test samples rendered pixels behind the pill.

**Scope note:** B and C change shipped dark. **Owner approved (2026-12-16): "yes, go with the brighter
aurora colours in dark too."** B and C ship in both themes; no veto item in the F4b PR.

## The icon in Fell (Claude Design handoff 2026-12-16, planner review; its own small PR after F3b)

Source: `docs/design/icon-fell/` (README, contact sheet, hinted SVG sources, the generator scripts, the
final files). The mark is **B, "fell sunrise"**: an amber `#F2A94B` sun behind an ink `#EDF2F7`
Lakeland ridge on `#0E141B`. The favicon gets a 1 px `#93A1B2` rim so it separates on dark tab bars
(6.1:1 on `#202124`); the home-screen icons have no rim. 16 and 32 px are hand-hinted. Planner checked
the contact sheet and the measurements: adopted as drawn.

It needs nothing from F4–F6, so it ships as its own PR once F3b has merged, before F4a.

**Build (Sonnet)**
1. Overwrite `frontend/public/`: `favicon.svg`, `favicon.png`, `apple-touch-icon.png`,
   `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`. Overwrite `landing/`'s three
   (`favicon.svg`, `favicon.png`, `apple-touch-icon.png`; the handoff's "same six in landing" is wrong,
   the site has no PWA icons). Never ship `extra-favicon-16/32.png`.
2. `frontend/vite.config.js`: rewrite the "film-spine P mark" comment (fell-sunrise mark; maskable
   scaled to 0.72 inside the r=205 circle). Manifest entries and colours unchanged.
3. `sizes="48x48"` on the PNG icon link in `frontend/index.html` and every landing page.
4. Landing `theme-color`: each of the 14 pages' `#181210` becomes the dark/light media pair
   (`#0E141B` / `#F2F5F8`). This is F6 amendment 3, moved here; F6 drops it.
5. Tests: no landing HTML has `#181210` in a theme-color; `favicon.svg` (both copies) has no `<text>`
   and no `<image>`; the two copies are byte-identical; each PNG has the size its name and the
   manifest give; the maskable PNG's corner pixels are the ground (bleed to the edge).
6. Changelog; PR body notes installed PWAs pick up the new icon when the browser refreshes the
   manifest (not instantly), and that `facebook-cover.png`/`logo.png` stay old but unreferenced.

## F6 plan: the website in Fell (Claude Design handoff 2026-12-16, planner review)

Source: `docs/design/website-fell/` (README, DECISIONS, `tokens.md`, three restyled stylesheets,
`fellify.py`, screenshots old/dark/light at 1440 and 390). Visual only; the editorial guide governs.
Builds after F5 (and after F4b, whose light values it reuses).

**Adopted as drawn** (planner accepts DECISIONS 1–4, 6–8; listed in the PR for veto): Figtree only, no
display face; the lockup loses the spine and coral, "Field guide to light" stays in ink-2; the site
follows `prefers-color-scheme` with no toggle, dark when no preference; primary buttons are the app's
`on` control, not amber; screenshots on a surface plate with a hairline and `#0E141B` backing, no device
frame; contents chips 36 px filled (passes 2.5.8); the hero's "go" stays ink italic; mono eyebrows and
table heads become Figtree 600 sentence case (CSS only: the source text is already sentence case);
`ink-dim` (3.55:1, failing) becomes opaque `ink-3`; legal `callout.warn` uses `danger`.

**Review amendments (override the handoff where they disagree)**
1. **Example verdict chips follow F3b as built, not the handoff's neutral Maybe.** The app now gives
   MAYBE `verdict-4` (dark `#F3C27A`, light `#94580E`) on a `heat-4` wash; WORTH_IT `verdict-5` on a
   `heat-5` wash; Poor `ink-3` (the app's STAND_DOWN word) on the stand-down hatch. The guide's chips
   must look like the app's, so DECISIONS 5 is replaced. Words stay "Worth it / Maybe / Poor", which is
   what the app says.
2. **The guide's colour keys switch with the theme.** `.ramp` (the score key) is the dark ramp today;
   under `prefers-color-scheme: light` it draws the light ramp from `palette.js`'s light stops (F4b), and
   `.ramp-night` the light aurora ramp (`docs/design/aurora-light/`). `.sw-tide` light `#0B6F93`.
   A test pins each key's stops to `palette.js` in both themes so the guide cannot drift from the app.
3. **`theme-color`** (moved to the icon PR, which lands first): every page's `<meta name="theme-color" content="#181210">` becomes a media pair
   (`#0E141B` dark, `#F2F5F8` light). Markup, not copy; a test scans every `landing/**/*.html`.
4. **Fonts:** every page's Google Fonts link swaps to Figtree (`ital,wght@0,400..800;1,400..600`); the
   CSP is unchanged (`fonts.googleapis.com` / `fonts.gstatic.com`). `acknowledgements.html` credits
   Figtree and drops Plex and Newsreader (the handoff's "HTML byte-identical" misses this: it is a
   factual correction, which the editorial guide's rule 5 requires).
5. **Purge:** no `Newsreader`, `Plex`, `Kodachrome`, `bone`, `coral`, `spine` or old warm hex left in
   `landing/` CSS or comments; `landing/README.md` and `photocast.css`'s header comment re-synced to Fell.
   `landingTypography.test.js` asserts Figtree only, no mono family, no `text-transform: uppercase`.
6. **Build from today's main, not the handoff's copies.** Apply `fellify.py`'s transform to the
   current stylesheets (or diff the handoff CSS against main first): the handoff copies are a reference
   implementation, and main may have moved since it was cut.
7. **Contrast tests for the site:** a site-token contrast test (both themes; text ≥4.5, focus ≥3) reads
   the tokens from `photocast.css` itself, like `tokenContrast.test.js` does for the app.
8. **Proof:** screenshots of every template at 1440 and 390, dark and light, against the handoff's;
   `diff -rq` shows no HTML change beyond the font link, theme-color metas and acknowledgements; the
   a11y run covers home, FAQ and one guide page in both schemes.

**Rejected copy suggestion:** "Fell avoids middots in the app" is wrong: F1c put middots between facts
through the shared `Facts` component. The site's "01 · Plan a shoot" labels stay.

**Out of scope, raised for the owner:** the favicon, the app icons and the PWA icons
(`landing/favicon.svg` and `frontend/public/*`) still draw the old warm mark (`#181210`, coral
`#E8593F`, bone). Neither handoff covers the brand mark; it needs a Claude Design pass of its own.
Retaking the site's app screenshots (in dark) stays with the owner (`landing-screenshots-to-replace.md`).

### F5i

- Retake the guide screenshots that show the heat field (3★ warm amendment) and fix their alt text, captions and sizes: map-phone, map-window, map-sunset, map-tide, map-hot-topics, ask-on-map, this-week-*, quiet-days; plus landing map-phone.webp (production capture).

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

  **The 3★ warm amendment (owner, 2026-12-17; supersedes the old stops and tokens listed here):**
  3★ means "take a punt if you're keen", so the ramp starts to warm at 3★, not above it. Dark stops
  3, 3.2, 3.9, 4.3 become `#B0743A`, `#BC7B3B`, `#E8963F`, `#F3AA58` (1, 2.2, 2.8 and 5 unchanged);
  light stops 3 and 3.2 become `#D2A06A`, `#D3965C`. `--color-heat-3` follows (dark `#B0743A`, light
  `#D2A06A`) and dark `--color-heat-4` is `#EB9B45`. Below 3★ stays cool, 3★ is flat dark amber, 4★ is
  lit, 5★ the brightest. The bloom gate (3, exponent 1.2) is unchanged, so 3★ does not glow. The
  3★ badge ink flips to dark (white would be 3.89:1). The legend of the rule is now "nothing below 3
  is warm". Pins: `scoreRamp.test.js` (below 3 cool and 3 and up warm, both themes; colour-blind
  distinctness of 2★ to 3★, 3★ to 4★, 4★ to 5★). The decision's home file `DECISIONS.md` (D3) is not in
  the repo tree, so it is recorded here.

  **The saturated warm blend (owner, 2026-12-21; supersedes the warm stops, tokens and light bloom above):**
  the cool stops (1, 2.2, 2.8) stay Fell's, the warm stops (3 and up) become saturated gold to fire orange, and the
  luminance rules stay (dark rises to 5★; light's warm stops deepen to 5★). Dark 3, 3.2, 3.9, 4.3, 5 are `#C4883A`,
  `#CF8C36`, `#FF9F40`, `#FFB650`, `#FFD27A`; light are `#EDB54E`, `#EFA340`, `#EC7322`, `#DE561A`, `#C43E10`.
  `--color-heat-3/4/5` are dark `#C4883A` / `#FFA544` / `#FFD27A` and light `#EDB54E` / `#E96C20` / `#C43E10`. The light
  ink bloom is the new light 5★, `[196, 62, 16]` (still `multiply`, alpha 255); dark's ember is unchanged. Why: the light
  theme read muddy (a tan 3★, a rust 5★ and a rust ink bloom painted a Worth it morning as terracotta). The pre-Fell
  temperature ramp sold conditions, but its dark 5★ was darker than its 4★, its 4.3 and 5 stops left the warm hue band
  (and red means a Met Office warning), and its 3★ to 4★ colour-blind separation was 9. The blend measures, with the
  repo's own rules:

  | | Dark | Light |
  |---|---|---|
  | Luminance order | rises at every stop | cool stops fall; warm stops 3 to 5 fall (5★ 0.152) |
  | Worst text contrast, black or white (needs 4.5) | 6.3:1 | 5.2:1 |
  | Warmth | none below 3★; all 3★ and up warm (saturation above 0.15, hue 15 to 60 degrees) | same |
  | Whole-star ΔE, deuteranopia and protanopia | 2 to 3 is 69, 3 to 4 is 17, 4 to 5 is 17 | 2 to 3 is 72, 3 to 4 is 16, 4 to 5 is 15 |

  1★ to 2★ is about 6 in both themes, unchanged. A new test pins CIELAB chroma of 45 or more on every warm stop, so the tan and
  rust cannot come back. The light "Maybe" window bar (`heat-4` inset on the pill) drops from 2.91 to 2.63:1 against the chip;
  the tier word carries the meaning, so this is accepted and flagged in the PR. Drawings and the handoff:
  `docs/design/heat-ramp-blend/`.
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
  phone month bar 46 px under the 69 px bar (a §4 row). **The month bar was removed (owner, 2026-12-19):** with Further
  ahead cut to about 90 days the list is about a dozen rows, the page cannot scroll past its end, so the later
  months' buttons lit up and moved nothing. The month headings in the list stay; there is no replacement.
- **Hot-topic icons (owner, 2026-12-18; Claude Design icon review, `docs/design/topic-icons-v2/`, Fell F5j T1b):** six icons said the wrong thing at badge size and five read as something else, so `TopicIcon` is redrawn: mist is fog lines (not the tide's ≈), aurora is curtains (not the Ask sparkle), Big seas is a breaking wave (the bolt is deleted everywhere), spring and king tide show their moon, storm surge is two waves with a rising arrow. The worst look-alike pair on the map falls from 0.80 to 0.66. (`DECISIONS.md` is not in the repo, so the decision is recorded here.)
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

- **F5j reverses F5e's move of the topic chips into the pull-down (owner, 2026-12-18):** discoverability, and a
  selected topic must always be visible and switchable on the map. The 4-day-strip cut's first condition is now
  met by the chips on the map (a toolbar row on a computer, a column down the right edge on a phone).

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
