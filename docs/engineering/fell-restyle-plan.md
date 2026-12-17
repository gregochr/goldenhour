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
  `#D98A3A`, 4.3 `#F0A656`, 5 `#FFC98E`. The literals live in `utils/palette.js` (F2c's fixed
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
  `#FFC98E`.
- Unrated marker: its `edge` dot is about 1.1:1 against 3★ `#6F7276`, so it becomes a hollow ring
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
- **scoreRamp.js:** `STOPS_LIGHT` (D3's 8 light stops, `#E4E9EF` … `#A33A17`) beside `STOPS_DARK` in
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
  heat-sea `#DBE4EE`, land `#B9C5D2`, coast `#8A9BB0`; heat-1..5 = light `rampHex(1..5)`;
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

**Handoff tooling stays off main (2026-12-16):** SonarCloud fails the quality gate on design-time
scripts under `docs/design/` (S5443, S8707, S9383 on the icon handoff's `sheet.py`/`png.js`). When a
phase PR carries a handoff folder, it leaves out the `.py`/`.js` generator and `measure/` scripts
(`aurora-light/measure/`, `website-fell/fellify.py`, `icon-fell/*.py|png.js`); they stay on this docs
branch. A builder that needs a measurement script reads it from here, and tests reimplement what they
assert.

### F4 split, as scheduled (planner, 2026-12-16)

F4b as written is too large for one reviewable PR, so it ships as two:

- **F4b, the light theme:** every item of "F4b: the light theme" and the F4 review amendments
  (selector block, boot script and CSP hash, light token values, contrast and completeness tests,
  guard, Light Gray basemap and `--basemap-filter`, `mark-rim`, the Appearance setting, Playwright
  projects, deleting `themeLock.js`), plus the two aurora items a light page cannot ship without:
  the **banner dark island** (aurora section item 1, with breath item 2) and the **map night island**
  (addendum A: `mapSurfaceTheme`). Aurora windows therefore paint with today's dark aurora ramp in
  both themes; the light aurora ramp of item 3 is never built (superseded by A). The light aurora
  chip and text values (`aurora-bright` `#00683F`, `aurora-strong-bright` `#003D17`) land here.
- **F4c, the aurora "lit" pass (both themes):** addendum B (brighter ramp, two-pass bloom, the
  `auroraRamp.js` note), C (cream cased viewlines, D1 and D2), D (banner curtain).

### F4b build review (2026-12-16, three lenses: tokens and guards; boot, store and settings; map and aurora)

Sent back to the builder: faded-ink text (52/60%) and `tide-light`, `star`, `topic-marker` failing as
light text; the away cell's .87 opacity; aliases not following into the islands; the date icon's
invert filter under `color-scheme`; guard gaps (openers honoured only in `index.css`,
`prefers-color-scheme` and `dark:` banned); the no-flash spec that proved nothing (now holds the
bundle); a stale system read in the store; the boot script's storage-throws case; Appearance on `.wf-seg`;
the selection ring outside the night island; tests for the island's derivation.
**D6 revised by the planner (listed in the PR for the owner):** the light heat field measured 1.56:1 at a
5★ core against 2.68 in dark, because dark's additive ember bloom has no light counterpart. Light gets
the subtractive twin, an "ink bloom" (`multiply`, the 5★ stop, the same coverage, confidence, mask and
3★ gates) plus full layer alpha; no additive glow in light still holds.

## F5 plan (drafted and reviewed 2026-12-16; the review amends the draft)

### F5 plan (drafted 2026-12-16, not yet reviewed)

Branches from `main` after F4b and F4c have merged (main is at #2262, v2.44.6, with F4a only; re-grep
every line number after F4b). Sources: `CLAUDE_CODE_PROMPT.md` F5, `DECISIONS.md` D7 to D13 and "Day
names", `Fell States.html` §A to §L, the owner decisions above. Where the prompt disagrees with
DECISIONS or this plan, this plan wins. Owner rule as before: no flags, no fallbacks; what is replaced
(code, CSS, tests, guide text, spec text) is deleted in the same PR. Each PR uses the `F5:` allowlist
label and sets `CURRENT_PHASE` (`controlsStandard.allowlist.js:8`, `'F3'` today) to `F5`.

**Split: nine PRs**, ordered so each is reviewable alone and the riskiest (map chrome) comes after the
foundations it reads. Interim releases are marked ▲ (each leaves a coherent screen; nothing half-moved).

| PR | Scope | Backend | Phone-only parts |
|---|---|---|---|
| F5a | Day names: one formatter | no | none |
| F5b | Away light: `/light?origin=` | yes, small | none |
| F5c | Header light, lockup spine, the two ambers merge ▲ | no | phone stacked times + popover |
| F5d | This week: warning chip, phone lens menu buttons, Your places fade ▲ | no | lens, fade |
| F5e | Map stepper pull-down, topic strip cut, phone map header | no | phone pull-down |
| F5f | Map toolbar and legend popover (D7 rest) ▲ | no | none (desktop/tablet chrome) |
| F5g | Place panel: best bet selected, Leave by, actions (D8, D11) ▲ | no | phone sheet's equivalent |
| F5h | Further ahead: month bar, family tiles, list + detail (D12) ▲ | no | month bar pin |
| F5i | Edge states §C, §D, §K sweep and the guide screenshots | no | 320 px |

Releases: after F5c (header complete), F5d (This week complete), F5g (map complete; F5e and F5f alone
leave the best bet and Leave by in the old places, which is acceptable but not worth a release), F5h.
F5b ships with F5c; it changes nothing a reader sees on its own.

#### F5a: day names, one formatter

- New `utils/dayNames.js`: `dayName(dateStr, today)` → `{word, date, spoken}` per DECISIONS "Day names":
  `Yesterday` (past windows only), `Today`, `Tomorrow` + quieter date; else `Thu 17`; spoken
  "Tomorrow, Wed 16"; never a full weekday. `eventName(dateStr, event, today)` → "Tomorrow sunrise".
  UK civil date only through `ukDateStr`/`appNow()` (Rewind).
- Sites (user surfaces only): `windowFirstCards.js:49` `dayLabelFor`, `components/map/windowControlModel.js:50`
  `dayHeading`, `heatstrip/HeatDayHeader.jsx`, `HeatQuietFold.jsx`, `mapDoor.js`, `mapDates.js`,
  `mapLanding.js`, the map title (`MapScreen.jsx` header), Your places chips (`YourPlacesRow.jsx`), Find
  results (`PlanSearch.jsx`/`planSearch.js`), `MapPlaceBody.jsx`, `outcomeRatingCopy.js`,
  `windowComingUpEntryModel.js`, `askModel.js`. Each old helper is deleted, not wrapped.
- **Out (kept):** Operations (`schedulerDay.js` `dayWord`, `travelDays.js`, `runsDay.js`, `skyEval.js`,
  `conversions.js` `formatDayClockUk`); admin, dense, not in the drawing.
- Tests: `dayNames.test.js` table (yesterday/today/tomorrow/+2/+6, a past window, the year boundary, the
  BST change night, Rewind via `appNow`); every site test that pins "Wednesday" or "Wed 16 Dec" changes
  with it. E2E smoke: `map-view.spec.js`, `further-ahead.spec.js` text pins re-checked.
- Spec: §3 gains a **Day names** row. Guide: grep `landing/guide` for full weekdays in captions.

#### F5b: away light (backend)

D9's away state ("Today at Keswick") needs times at the away origin; `/api/user/settings/light` serves
home only (`TodaysLightService.getTodaysLight`, `UserSettingsController.java:267`).
- `GET /api/user/settings/light?origin=<regionId>`: optional, the same `origin` the reach-verdicts call
  takes (`ReachVerdictService`, region base coordinates). With `origin`, `buildFor(base lat/lon, …)` and
  `label`/`shortLabel` name the base ("Keswick"); unknown or disabled region → 404, never home's times
  under another name. No role gate (light is free; drive is Pro). The path stays under
  `/api/user/settings` (never cached; already in `HttpCachingConfigTest.personalDataPathsAreNeverFiltered`'s
  prefix: verify, and add the query form if the test is exact-match).
- `lightApi.js` `getTodaysLight(originRegionId)`; `useTodaysLight(settingsVersion, originRegionId)` refetches
  on origin change; a stale answer for a previous origin is dropped (key the answer by origin).
- Tests: controller (home, away, unknown region, no postcode 204, away with no postcode = 200 for the
  region), service at a fixed `Clock`, hook re-fetch on origin change and out-of-order answers.
- Docs: `api-endpoints.md`, `platform.md` (today's light). Jacoco per class 95/90.

#### F5c: today's light in the header ▲

- **Desktop/tablet** (§B strips): after the wordmark, "Today" (or "Today at Keswick"), then
  `Sunrise 08:22 blue from 07:38` and `Sunset 15:39 blue until 16:24` with sun-up/sun-down glyphs, all
  served (`sunrise`, `civilDawn`, `sunset`, `civilDusk`); no postcode: "Set a postcode to see sunrise and
  sunset" (the calmed `nudge`, F4b), still a button into settings through `closeShellLayers`. Find field
  and Ask field share the row (§B).
- **Phone** (§B): sunrise over sunset, stacked, 13 px 700, between the wordmark and ⌕ Find, inside the
  52 px masthead (measured, no added height). Tap → popover "Today at Home" with all four times and
  "Times for another place ›". Away: "At Keswick" above the times. No postcode: "Set a postcode" (the
  existing nudge, now in the row instead of its own slim line).
- **The popover** is a non-modal disclosure popover like `MastheadMenu` (button `aria-expanded`, Escape
  and outside press close, focus returns to the button), **not** a dialog: no `useBackLayer`, no history
  entry, so `MAX_LAYER_DEPTH` is untouched. It is listed in `closeShellLayers`' callers' close set
  only if the ☰ menu is (follow the menu exactly).
- **Origin control (desktop):** the drawing drops today's tick line, which also carries the origin chip,
  ⌂ and the desktop Find button (`MastheadTickLine.jsx`). Planner default: "Today" / "Today at Keswick"
  becomes the origin button ("From Home ⌄" semantics, opening the existing origin chooser), ⌂ follows it
  while away, and Find moves into the row as a field (it is already one in the map header). The focus
  handoff rules in `MastheadTickLine`'s doc (slot swap, ⌂ departure, nudge successor, `fallbackFocus`)
  move with the code and keep their tests (`planOriginShell.test.jsx` sheet case).
- **Deletes:** `shared/MastheadLight.jsx` and its test (the gradient rule is not drawn), the tick line's
  time row and `LightTime`, `.wf-tick-*` CSS that only it used, `LIGHT_GOLDEN`, `LIGHT_RULE_COLOURS`,
  `LIGHT_RULE_DIM` and their `PALETTE` keys (`palette.js:30-55,270-272`), `mastheadColours.test.js`'s rule
  pins, the `css-font-9` count for `.wf-tick-times` (allowlist line 44: 2 → 1, reason rewritten).
  `TodaysLightResponse.stops` then has no reader: keep it this PR (wire contract), and list its removal
  as a follow-up backend PR (or drop it here with `JsonDateFormatContractTest` updated; planner default:
  follow-up, so F5c stays frontend-only).
- **Ambers merge (owner 2026-12-16):** the sun glyphs and any golden time take `sun`; `#E0A542` is gone.
- **Lockup:** `BrandLockup.jsx` loses `SPINE_GAUGE` and the spine markup and the Javadoc that defends it
  (all three variants: masthead, compact, auth; `PlanErrorBoundary`, `AuthShell` follow). The `<h1>`
  "PhotoCast" stays (`forecast.spec.js` locates by it).
- **Spec:** §4 Masthead row ("brand, today's sunrise and sunset stacked, ⌕ Find, ☰; ≤ 52 px"), §5 item 1,
  §6.4 "Masthead light times" bullet, §7 D4, §10 acceptance line, C7 (9 px list loses the light strip),
  C8. `map-tab.md`/`plan-tab.md`/`platform.md` masthead text. Guide: `planning.html`/`this-week.html`
  light-times sentences, screenshots.
- **Tests:** home/away/none/undefined (failed fetch: no claim, nothing drawn) × phone/desktop; phone row
  height ≤ 52 at 390 and 320 (smoke box assertion); popover open/Escape/outside/focus return; the nudge
  button still routes through `closeShellLayers`; desktop masthead computed widths at 1024 and 1440 (no
  wrap with Find and Ask fields).

#### F5d: This week ▲

- **Warning chip** (prompt item 1): the full-width lane (`WindowGlanceLanes.jsx`, `WindowGlanceLanesParts.jsx`,
  `WarningStrip.jsx`) becomes a filled level chip (official colour from `utils/warnings.js`, black text,
  level word) then plain ink text "Warning of rain"; attribution (`WarningFooter`) under it as today.
  Lane stays a button that opens the window on the map. Height ≤ today's; first day still ≤ 220 px (§4
  target; smoke box assertion). Contrast: black on each official colour measured (Red included) in
  `tokenContrast.test.js`. No icon, triangle or logo (`weather-warnings.md`). Map, Ask and Further
  ahead chips (`WarningChip.jsx` users) unchanged unless the brief finds them drawn otherwise.
- **Phone lens** (D13): `WindowFirstLensBar.jsx` under `isMobile` only: Drive and Rating become two
  disclosure buttons ("Drive 1h30 ⌄", "Rating Any ⌄", `shared/Caret`) each opening a small popover that
  holds today's `.wf-seg` `aria-pressed` group (stacked). Picking closes it and returns focus to its
  button. Same values, same `useRatingLens`/drive state, same guide `?`. Desktop and tablet keep the
  segmented controls: `!isMobile` branch byte-identical, proved by a 1024/1440 computed-style diff on a
  paused clock (the F2a method) and by unchanged desktop tests.
- **Your places fade** (D13): a right-edge mask on the scroller in `YourPlacesRow.jsx`, only while it
  overflows and is not scrolled to the end; phone only; decorative (no a11y change).
- **Spec:** §3 Warnings row (replace "level triangle" with the chip rule), C5 ("On a phone, a one-of-N
  that does not fit may be a disclosure button whose popover holds the segmented group"), §4 lens row
  (height re-measured), `controlsStandard` rule/allowlist for the new caret buttons if the scan flags them.
- Lite: the lens is unchanged for Lite (Drive is the Pro door today: keep its pill and upsell inside the
  menu button, or the button itself carries the `Pro` pill; follow `roles-and-gating.md`).

#### F5e: stepper pull-down, topic strip cut, phone map header

- **Pull-down content** (§E phone, §F desktop): "Blue hour 07:43–08:27", "Golden hour 08:27–09:38" (the
  window's served score-row light, today in `MapScreen.jsx:159-191`), "Also this window" (the hot-topic
  chips, `MapTopicChips.jsx`, and the big-seas line as one chip, `BigSeasLine.jsx`), and on the phone
  "From Home ⌄" (the origin, today `originFact`).
- **Desktop:** the block sits at the top of the existing menu (`WindowControlMenu.jsx`), **outside** the
  `role="listbox"` (the `EarlierHead` precedent, :11-16); the window list stays below. **Phone:** a new
  pull-down on the stepper (`WindowControl.jsx:400` says there is none today), a non-modal popover
  (`aria-expanded`), answered by the map's Escape ladder (`utils/mapEscape.js`, `mapForeignModal.js`
  unchanged: it is not a foreign modal). No Back entry. The dock (Other windows, Tide, Ask, Layers)
  unchanged.
- **Topic strip cut, both owner conditions in this PR:** (1) each "Also this window" chip toggles its
  topic's highlight (`aria-pressed`, the `MapTopicChips` behaviour, so the phone keeps a route to every
  topic when the big-seas chip replaces the row); (2) the big-seas chip's detail lists high-water times,
  each a button that jumps to its high-water window (the strip's HW ticks; reuse the strip's jump
  handler from `useTopicStripEffects.js`, moved). Then delete `MapTopicStrip.jsx`, `MapTopicStripGrid.jsx`,
  `MapTopicStripHeader.jsx`, `mapTopicStripModel.js` (and its localStorage keys: a one-line cleanup that
  removes the stale keys on load, deleted in F5i), `hooks/useTopicStrip.js`, `useTopicStripEffects.js`,
  the strip CSS (`index.css` `.wf-topic-strip*`, `.wf-tl-*`), the tests (`MapTopicStrip*.test.jsx`,
  `MapViewTopicStrip.test.jsx`, `mapTopicStripCss.test.js`, `mapTopicStripModel.test.js`,
  `useTopicStrip.test.jsx`, `mapTopicStripFixtures.js`), its uses in `MapBottomLeftChrome.jsx`,
  `MapPeekSheet.jsx`, `MapPhonePeek.jsx`, `useMapMeasurements.js`, and the guide text
  (`map.html`, `reading-the-forecast.html`, `index.html`, `guide.js` ids via `guide/moved.js`).
- **Phone map header:** keeps title ("Tomorrow sunrise Wed 16", F5a), verdict line, Find, ✕, ‹ event ›,
  the warning row and the Met Office credit under it (D10). Light facts and the origin button leave it;
  the map gains ~50 px (measure). Desktop keeps "From Home ⌄" on the title line (§F).
- **Spec:** §6.4 header bullet (the light moves to the pull-down on phones; desktop title line), §10,
  `map-tab.md` (pull-down, chips, strip gone). Tests: pull-down content per role (Lite sees no Pro-only
  topics, as today), chip toggle, HW jump, Escape ladder order, phone header height.

#### F5f: toolbar and legend (rest of D7) ▲

- Toolbar top-left (desktop/tablet): Regions (`RegionsJump.jsx`), List, Tide, Filters with a count badge
  (`FiltersPopover.jsx`); moved from `MapTopRightChrome.jsx`. **Tide** is an `aria-expanded` button that
  shows the existing `MapTideStrip` (no new chart). **Filters badge** replaces `MapLensNote.jsx` (deleted).
- Legend bar bottom-left (ramp, Poor … Worth it, ⌃) opens one legend popover holding today's
  `MapLegendPanel.jsx` rows, the "not scored yet" row (from the toolbar cluster), the rings toggle (kept
  as the C5 `aria-pressed` chip, `MapLegendPanel.jsx:271`, not the drawing's switch), the confidence note,
  and the counts footer (`MapCountsFooter.jsx` content moved, component deleted). Zoom bottom-right.
- Scored toast unchanged. Desktop Ask field: already in the map header (`MapScreen` `ask`); verify only.
- Phone: unchanged (Layers in the peek sheet carries the legend); `isMobile` gate at the call site.
- Tests: label-placement obstacles (`--wf-chrome-tl-h`, `useMapMeasurements.js`) re-measured; a
  `map-glance.spec.js` box assertion that no chrome overlaps the place panel at 1024 and 1440.

#### F5g: the place panel ▲

- **Best bet** (D7 row 1): the window's best place opens selected on arrival (desktop/tablet); the served
  reason (`card.pick.headline`/`detail`) sits under "Why it's the best bet" in `MapPlaceBody.jsx`. The
  pill and panel go: `MapBestBetWhy.jsx` (`MapBestBetWhy`, `MapBestBetPanel`, `MAP_BEST_BET_PANEL_ID`),
  `.wf-bestbet-panel`, its tests. (The heading order fixed in #2261 dies with it; the place panel's
  name-over-descriptor order is the one rule.) Lite: pick is null, so no section; never re-derived.
- **Actions** (`MapPlacePanel.jsx:335-356`, `MapCallout.jsx:615` for the phone): one primary `go` button
  "Leave by 06:13" + sub-line "1 h 48 drive, arrive 08:01, 20 min before sunrise" from `leaveByParts`
  (`utils/leaveBy.js:207`, D8: no new derivation); no drive known → "Directions". It is a link (↗, new
  tab, `rel="noopener noreferrer"`) to a maps URL carrying **only the place's coordinates** (never the
  home postcode or origin). "Show in This week" quiet secondary. Past window: "Zoom to it" alone (D11);
  `Zoom to it` leaves every live window.
- Lite viewline upsell moves from `MapBottomLeftChrome.jsx` (`viewline-upsell-chip`) into the panel
  above the actions, Lite only.
- **Phone:** the place sheet (`MapPeekSheet`/`MapPhonePeek`/`MapCallout`) gets the same go button.
  Best-bet-on-arrival is desktop/tablet only (planner default; on a phone a sheet on arrival hides the
  map): the phone sheet shows "Why it's the best bet" when the best place is opened.
- Spec C4 already reserves `go` for this; `map-tab.md`, guide `map.html:76` sentence. Tests: Pro with
  drive, Pro without, Lite, past window, away origin (Leave by from the origin's drive), link href has
  no postcode.

#### F5h: Further ahead ▲

- Phone: month bar ("Dec 3"…) under the intro, 46 px, pinned under the 69 px bar (`useLensReserve`
  measures both); tap scrolls to the month rule. Desktop ≥ 1024: list (~560 px, one-line rows: icon,
  title, date, figure) + detail panel right; first watched row selected on arrival, else the first (D12);
  640–1023 keeps the phone layout (planner default, no drawing).
- Seven family tiles, 32 px tinted, one icon each (`ComingUpEntry.family`: coastal, aurora, air,
  night-sky, sun-moon, dust, eclipse; served); delete the left-edge rule (`index.css:10250`
  `.wf-cu-ent` `border-left`, `--wf-cu-accent` if orphaned).
- Facts one per line (served rows, no labels: D12 needs **no backend field**); the F1c middot rule applies.
- Files: `FurtherAhead.jsx`, `FurtherAheadParts.jsx`, `furtherAheadModel.js`, `useFurtherAheadView.js`,
  `useFurtherAheadFocus.js`, `WindowComingUpEntry*.jsx`, `windowComingUpEntryModel.js`.
- Focus/a11y: the detail panel is a region labelled by the row title, not a dialog; selecting a row moves
  no focus; unwatch keeps today's focus rules (spec §6.2). Spec §5 item 6 and §4 (month bar row).

#### F5i: edge states sweep

§C (passed sunrise "Sunrise 08:22, Gone", quiet fold with topic count, empty hint), §D (filled
sentence-case Pro pills, upsell sheet), §K (320 px, 768 px). Only what F5a–h did not already reach; each
item to its drawing; deletes the F5e storage-key cleanup line. Guide screenshots retaken (dark; F6 does
light). Spec §4 "Gone note" row text.

Also in F5i (owner, 2026-12-16): the Lite aurora popover is hidden under the masthead on a 390 px phone.
This predates the restyle: it is on main before F4c, and F4c's Lite roots at z 19 did not cure it. Make the
popover clear the 52 px masthead at 390 and 320, and add a smoke box assertion that its top sits below the
masthead's bottom.

#### Risks and open questions (planner default in brackets)

1. Desktop origin control once the tick line goes [the "Today"/"Today at Keswick" label is the origin
   button; ⌂ beside it while away].
2. "Times for another place ›" in the §B popover [opens the existing origin chooser; no new feature].
3. Best bet selected on arrival on phones [desktop and tablet only].
4. Map warning chips and warning lens (`MapWarningChips.jsx`, `MapWarningLens.jsx`) have no row in D7
   [stay in the header's warning row, as the prompt's phone list keeps it].
5. Directions provider [a universal maps URL with coordinates only; Apple/Google by platform is a
   follow-up].
6. 640–1023 px Further ahead [phone layout].
7. `TodaysLightResponse.stops` unread after F5c [follow-up backend PR deletes it].
8. Away light for an unknown or disabled region (404) [the header shows the label alone,
   "At Keswick", with no times; never home's times under another name].
9. Size: F5e and F5f touch `MapView.jsx` (6,735 lines); keep each to moving props, no refactor.

#### Conflicts with CLAUDE.md or the spec, called out

- Spec §3 **Warnings** says "level triangle"; `weather-warnings.md` forbids a triangle. F5d amends the
  spec to the chip; no triangle is drawn.
- The legend drawing's rings **switch** breaks C5; the existing `aria-pressed` chip stays.
- Phone lens **menu buttons** break C5 as written; F5d amends C5 for phones only.
- Phone **light times** reverse spec D4 (§4, §5, §6.4, §7, §10); F5c amends them (owner's call, README).
- The desktop **stepper pull-down** is a `role="listbox"`; the drawn light and chips cannot be options, so
  they sit outside it.
- **Back**: new popovers (header light, phone pull-down, lens menus, legend) are non-modal popovers on the
  `MastheadMenu` precedent, never `useBackLayer` layers; CLAUDE.md's "a layer Escape closes takes
  back=close" is read as dialogs only. The reviewer should confirm; if the owner wants Back to close
  them, that is a `dialogHistory` change and its own PR.
- **Phone-only** (`useIsMobile`, max-width 639): F5d's lens and fade, F5c's stacked times, F5e's
  pull-down are phone-only; each PR proves desktop and tablet unchanged by computed-style diff where it
  claims so. F5c, F5f, F5h change desktop deliberately and say so.
- **Personal data**: away light rides `/api/user/settings/light` (never cached); the directions link
  carries no postcode.

### F5 plan review (2026-12-16; overrides the draft where they disagree)

## F5 plan draft: adversarial review (2026-12-16, read-only)

All code was checked against `origin/main` (884ac1b13, v2.44.6), extracted to the scratchpad. The local checkout is
on `claude/practical-gauss-2urlou`, 28 commits ahead of and 21 behind main, so its `frontend/src` is stale. Do not
re-grep line numbers there.

### Verdict

The split is sound and most of it is faithful to D7–D13. Six findings need fixing before the build briefs go out:

1. F5b changes the shared `light` prop.
2. The topic-strip delete list is incomplete.
3. The best bet's region-only and "also" cases are not handled.
4. Leave by and Directions ignore the existing facts row and the drive point.
5. F5f runs into the top-left chrome.
6. Day names would strip the month from Further ahead.

The Back reading is correct.

### HIGH

**H1. F5b silently changes the `light` prop that the heat strip's gone note also reads.**
- `App.jsx:498` calls `useTodaysLight(homeSettingsVersion)`. `WindowFirstShell` hands `light` both to the masthead
  (`:2388`, `:2394`) and to the heat strip (`:2651`).
- The spec's gone-note row (§4) says: "The time is the shell's `light.sunrise`, verbatim, and only at home; away, or
  with no light, `Sunrise · gone`."
- Keying the hook by origin either breaks that rule or makes the gone note name the origin's sunrise. Nobody has
  decided which.
- The away origin also lives in `WindowFirstBriefingContext` (`:411`), below `App`, so `App` cannot pass it to the
  hook.
- **Fix:** keep home light and away light as two values. The masthead reads `away ?? home`. The gone note keeps
  home-only, or the plan decides otherwise and amends §4 in the same PR. Fetch the away light inside the shell, where
  `origin` is in scope, and say so in F5b.

**H2. F5e's topic-strip delete list misses live code and tests.**
- Draft list: `MapBottomLeftChrome`, `MapPeekSheet`, `MapPhonePeek`, `useMapMeasurements`.
- Also on main:
  - `MapView.jsx` (7 references).
  - `topicStripHeight` plumbing in `MapCanvasLayers.jsx:378,445`, `MapCallout.jsx:199,275,487` and
    `MapPlaceBody.jsx:817`.
- Tests not listed: `MapTopicStripHighWater.test.jsx`, `MapTopicStripParts.test.jsx`,
  `MapTopicStripPropTypes.test.js`, `MapTopicStripTideLight.test.jsx`. Tests that touch the strip:
  `mapChromeZLadderCascade.test.jsx`, `MapCallout.test.jsx`, `MapCanvasLayers.test.jsx`, `MapPhonePeek.test.jsx`,
  `MapBottomLeftChrome.test.jsx`, `MapStatusAndDoors.test.jsx` (its `MapViewTopicStrip` entry),
  `useMapMeasurements.test.jsx`, `mapDoor.test.js`.
- The HW jump handler is not in `useTopicStripEffects.js`, which only reports the strip's height. It is `tick()` in
  `hooks/useTopicStrip.js:110`, which calls `onSelectHw` in `MapView` and reads `grid.hwTicks`, built in
  `utils/mapTopics.js`. `mapTopics.js` must stay.
- **Fix:** the brief carries the full `git grep -l "TopicStrip\|topicStrip"` list above. It moves `tick`'s behaviour
  (park focus, then `onSelectHw(row, "Window moved to … high water …")`), not `useTopicStripEffects`.

**H3. Best bet into the place panel (F5g).**
- The deletion is what D7 asks for. `DECISIONS.md` D7 row 1: "Best bet · why | Place panel: the best bet opens
  selected; its reason sits under 'Why it's the best bet'". The §F placement table (`Fell States.html`) says the
  same: "Place panel: the best bet opens selected on arrival".
- The draft is right to delete `MapBestBetWhy`/`MapBestBetPanel`. The PR body should tell the owner that the #2261
  panel goes with them.
- What the draft misses (`map-tab.md:316`, `MapBestBetWhy.jsx`):
  - (a) The pick is a REGION pick: "The words are the **region gloss** (`PlanWindowProjector.candidate`)".
    `locationName`/`locationId` are null when the neighbour guard names the region only (`plan-tab.md`, neighbour
    guard). So there is sometimes no place to open. Say what happens: open the region panel with the reason, or
    nothing.
  - (b) An "also" pick reads "Also good · why". D7 gives it no home, so deleting the pill drops it. Either show it
    in the also-pick's place panel or list it as an owner question.
  - (c) The drawing's heading sits over the place's own `why` paragraph (Fell States line 792 wraps the existing
    `<p class="why">`). The draft uses the region gloss instead. Decide which text, and do not show both as "why".
  - (d) Best-on-arrival must not override a door that names a place (a Find place pick or an Ask pick). It applies
    only when the door names none.
  - (e) Selecting on arrival moves focus. Say where focus goes, and that the view's Back layer and `#map/...` url
    are unchanged.

### MEDIUM

**M1. Leave by (F5g) must reuse the existing fact, not rebuild it from `leaveByParts`.**
- `utils/mapCallout.js:158` `calloutLeaveBy` and `:197` `calloutFacts` already produce "Leave by" with the
  midnight-crossing day word (`(Mon)`), the `arrive …, 20 min before sunrise` detail, the `past` suppression and
  `compactArrive`.
- The facts row already prints Drive and Leave by in the panel and the phone card. The owner's delete rule therefore
  requires removing the facts-row `leave` (and probably `drive`) entry when the button takes them.
- When the minutes are measured to a drive point (`driveTo`, "1h 20min to Glenridding"), the directions URL must go
  to the drive point (`drivePointLat/Lon`, served on `LocationDto`), not the summit pin. Otherwise the Leave by time
  and the route disagree.
- Night windows (aurora, astro) have no sunrise or sunset word. Say that they get "Directions".
- Lite has no drive, so Lite always gets "Directions". State it.

**M2. F5f collides with the top-left chrome.**
- `MapTopLeftChrome.jsx` holds the best-bet pill, the big-seas line, topic chips, the Find note (`map-find-note`) and
  `MapWarningChips`/`MapWarningLens`.
- F5f puts the toolbar top-left while, in the draft's order, the best-bet pill is still there (it leaves only in
  F5g) and the warning chips stay.
- **Fix:** do F5g before F5f, or have F5f say how the toolbar stacks with what remains, re-measuring
  `--wf-chrome-tl-h`.

**M3. Missing D7 rows.**
- "Find rows → the Find field's own results list in the header" is not mapped. Today that is the `map-find-note` row
  in `MapTopLeftChrome`.
- Also unmapped: the Lite aurora door in the window menu (`map-tab.md` "Lite aurora door") and the
  `TideUpsellPopover` (Lite's Tide button target).
- `MapToolbarCluster`/`MapHeatLegend` in `MapTopRightChrome.jsx` (the colour key and unscored line) should be named
  in F5f's delete list.

**M4. New popovers must join `openMapMenu`.**
- `MapView`'s single exclusive menu state already holds `'jump' | 'filters' | 'legend' | 'window' | 'window-panel' |
  'peek:*'`, and `openWarningId` is "exclusive with every `openMapMenu` menu" (`map-tab.md`).
- The phone pull-down, the Tide toggle and the merged legend popover need to be values of `openMapMenu`, not new
  booleans. Otherwise two can be open at once and the Escape ladder disagrees.

**M5. Big-seas as an "Also this window" chip needs a control pattern.**
- Condition 1 makes every chip an `aria-pressed` toggle. Condition 2 gives the big-seas chip a detail with HW
  buttons. One element cannot be both (C5).
- `BigSeasLine` also has its own jump ("On the sunset ›" / "See Saturday ›"), and a compact form about ANOTHER day,
  which is not "this window".
- **Fix:** specify toggle chip plus a disclosure row for the detail. Keep or drop the existing jump. Decide whether
  the other-day form survives.
- Lite's locked chips open a `ProUpsellDoor`. Nested inside a popover, that needs its Escape ordering tested.

**M6. Day names (F5a) overreach.**
- `DECISIONS.md` scopes the rule to "day headers, the best line, Your places chips, the map title and stepper, and
  Find results".
- The draft adds `windowComingUpEntryModel.js` (Further ahead), `askModel.js` and `outcomeRatingCopy.js`.
- Further ahead spans 90 days. The drawings print "Tue 22 Dec" and "25–26 Dec" with the month, and the entry model's
  chips already add the month. "Thu 17" there would be ambiguous.
- `planSearch.js:364-368` deliberately indexes the FULL weekday as a search word. Keep it as a match term; change
  only the displayed caption.
- `mapLanding.js:36` documents `dayLabelFor` returning a full weekday, and both callers need checking.
- **Fix:** list the out-of-scope surfaces explicitly. Add a test that a "Wednesday" query still finds Wednesday's
  window.

**M7. Desktop origin (F5c Q1): the planner default is an invention.**
- The drawing's desktop header has `<div class="tdyd" aria-label="Today at Home">`, a div with no origin control
  (`Fell States.html` `desk()`).
- The phone already has a precedent (`MastheadTickLine.jsx:235-243`): "the away origin is named by the lens caption
  and undone from the ☰ menu". Find sets it.
- Extending the phone's pattern to desktop invents nothing. Making "Today" a button invents a control. Offer the
  precedent as the default.
- F5e's "Desktop keeps 'From Home ⌄' on the title line" is also wrong as a description. Today the desktop map
  header's origin is an inert chip in the tools row (`MapScreen.jsx:40-46`; `originFact` is phone-only,
  `WindowFirstShell.jsx:2807`). It is a move and a new button.

**M8. Phone lens (F5d) side effects.**
- The phone's two chip rows become one row, so the reservations change. `useLensReserve` and `index.css`'s
  136px-phone and 60px-desktop literals carry `scroll-margin-top` (SC 2.4.11).
- The phone label today is "Rated" (`WindowFirstLensBar.jsx:355`), and away it shows "From Keswick" (`:331`). The
  drawing says "Rating Any ⌄". Either rename on both widths or keep "Rated" (desktop stays segmented). Say which, and
  what the away label is.
- Desktop's masthead loses the tick-line row in F5c. Re-measure the desktop reservation there too.

**M9. F5h misses the desktop month bar.**
- The prompt: "Browser (≥ 1024 px): a list on the left (≈ 560 px) with the same month bar". The drawing
  `furtherDesk()` puts `mjump()` inside `.flist`.
- The draft has the month bar on the phone only.
- "Facts one per line … the F1c middot rule applies" contradicts D12 ("not a dotted run"). Drop the middot clause.
- The drawing shows Further ahead as its own screen with "‹ This week". Spec §5 keeps it a section of the one screen.
  Say it stays a section with no route.
- Add `landing/guide/further-ahead.html` (spec §8).

**M10. Docs and spec missing per PR.**
- F5f lists no `map-tab.md` or guide (`map.html` legend and toolbar) updates.
- F5d lists no guide text ("the Drive and Rated filters", `landing/guide/index.html:38`, `this-week.html`).
- F5g lists only one guide sentence. It also needs the "Best bet" item at `map.html:58`.

### LOW

- **Popover close set.** The ☰ menu IS in `closeShellLayers` (`setMastMenuOpen(false)`, `WindowFirstShell.jsx:668`).
  So the light popover must be shell-controlled state cleared there. Drop the "only if" hedge. The same applies to
  the phone lens menus if they live in the shell.
- **F5b status codes.** `reach-verdicts` answers 400 for "a region with no base". Use 400 for no base and 404 for an
  unknown id, matching the existing `origin` convention.
- **F5b caching test.** `HttpCachingConfig` matches the request path exactly (`REVALIDATABLE_READ_PATHS.contains`).
  The query string is never part of it, and `/api/user/settings/light` is already pinned
  (`HttpCachingConfigTest.java:109`). Nothing to add. State that, not "verify".
- **F5c delete list.** Also covers `paletteTokens.test.js:55-56,83` (the `LIGHT_GOLDEN`/`LIGHT_RULE_*` pins),
  `MastheadLight.test.jsx`, and `AuthHeading.jsx` (a fourth `BrandLockup` user). `LightTime` lives at
  `MastheadTickLine.jsx:20`.
- **Ambers.** `#E0A542` is also `--color-topic-marker` (`index.css:266`, tide HW lines and the king marker). "#E0A542
  is gone" would recolour tide markers. Scope the merge to `LIGHT_GOLDEN` → `sun` and leave `topic-marker` alone
  (or ask).
- **Stale storage-key cleanup line (F5e → F5i).** Invented and not asked for. Stale keys are harmless. Drop it rather
  than add code that a later PR deletes.
- **F5i screenshots.** F5i retakes the guide screenshots and F6 retakes "every shot" again (prompt F6 §2). Pick one.
- **Unbuilt drawings.** The prompt's item 8 says "§C–L". F5i covers C, D and K only. Say that §H (Ask dock 440 px),
  §I, §J and §L were reached by F2–F4 or are out, so nothing is silently dropped.
- **Phone ⌂ button.** The phone map header's away-home ⌂ (`MapScreen.jsx:43`) is not in the prompt's keep-list.
  Say whether it moves with "From Home" into the pull-down.
- **"F5: allowlist label".** No `Fk:`-prefixed entries exist today. Clarify that the label marks temporary entries
  F5 adds. Bumping `CURRENT_PHASE` from `F3` to `F5` is harmless.
- **`MapView.jsx` size.** 6,735 lines on main, which the draft has right.

### Lens 1: invariants

- **Back.** Correct. `plan-tab.md` "Back": "**never registered:** menus and popovers, the docked Ask panel and
  guide, the Map callout / peek sheet / drilldown panels". `MastheadMenu.jsx:13` ("A popover, not a dialog"),
  `FiltersPopover` and `RegionsJump` (`useOutsideDismiss` plus their own Escape) register nothing, and their phone
  `BottomSheet`s pass no `back`. `MAX_LAYER_DEPTH` is untouched. "Times for another place ›" opens Find, which is
  already a registered layer.
- **Personal data.** Fine (see the F5b caching test above). The directions link with coordinates only is right.
- **Backend-heavy.**
  - Leave by reuses `leaveBy.js`.
  - The best bet uses `card.pick` (served, nulled for Lite).
  - Further ahead's families are served.
  - The pull-down light is the served score-row light.
  - No re-derivation found. H3(a) must not be "fixed" by re-picking a place on the client.
- **Phone-only.**
  - F5c, F5f and F5h change desktop deliberately, and the draft says so.
  - F5d's `!isMobile` byte-identical claim is plausible.
  - F5e's desktop menu block is a desktop change. Label it as one.
- **Roles.** Covered except Lite's Tide button target (`TideUpsellPopover`) and Lite's "Directions"-only button.
- **UK date.** F5a goes through `ukDateStr`/`appNow`, which is good. Add the "Yesterday" past-window case at the
  BST boundary, already listed.

### Lens 4: paths checked on origin/main

About 80 cited files exist, all of them except a standalone `WarningFooter.jsx` (it is an export of
`WarningChip.jsx:149`; `WindowGlanceLanesParts.jsx` also uses it).

Line references verified:

| Reference | Status |
|---|---|
| `windowFirstCards.js:49` `dayLabelFor` | OK |
| `windowControlModel.js:50` `dayHeading` | OK |
| `UserSettingsController.java:267` | `:268` |
| `MapScreen.jsx:159-191` | OK |
| `palette.js:30-55,270-272` | OK |
| `controlsStandard.allowlist.js:8` and `:44` | OK |
| `WindowControlMenu.jsx:11-16` (`EarlierHead`, `:14-18`) | OK |
| `WindowControl.jsx:400` | OK |
| `MapLegendPanel.jsx:271` | OK |
| `MapPlacePanel.jsx:335-356` | OK |
| `MapCallout.jsx:615` (phone-only, confirmed) | OK |
| `leaveBy.js:207` | OK |
| `index.css:10250` | OK |
| e2e specs (`src/test/e2e/{forecast,smoke/map-view,smoke/map-glance,smoke/further-ahead}.spec.js`) | OK |

Wrong file: `useTopicStripEffects.js` as the jump handler (H2).

### Lens 3: splitting

- F5b is needed. Today the times are always home's (`MastheadTickLine.jsx:157-171`: "an away origin does not move
  it"), and D9/§B want "times for another place". Neither the briefing nor the settings API serves today's
  civil dawn, sunrise, sunset and civil dusk for a region base. `TodaysLightService.buildFor` takes lat/lon, so the
  endpoint is small.
- `TodaysLightResponse.stops` can be deleted in F5c, which is then a backend+frontend PR (owner delete rule). That is
  better than a follow-up.
- Order: put F5g before F5f (M2).
- F5e's release note is right: F5e ships with F5f or F5g.

### The 8 owner questions

| # | Whose? | Basis |
|---|---|---|
| 1 Desktop origin | Partly answerable | The phone precedent (lens caption plus ☰ go-home, Find to set) and the drawing (no desktop control). Ask the owner only if they want more. |
| 2 "Times for another place ›" | Answerable | It is the origin chooser (Find). D9: away = "times for another place". |
| 3 Best bet on arrival on phones | Owner's | D7 has no width limit and the prompt says "and the phone sheet's equivalent", so the sources lean towards everywhere. A real UX trade-off. |
| 4 Map warning chips | Mostly answerable | The prompt keeps the warning row in the phone header. D10 says the credit stays under it. The desktop header drawing shows none; ask only for desktop placement. |
| 5 Directions provider | Owner's (minor) | The default is fine. Note the drive-point destination (M1). |
| 6 Further ahead at 640–1023 px | Answerable | The prompt says "Browser (≥ 1024 px)". |
| 7 `stops` unread | Not the owner's | The engineering delete rule: drop it in F5c. |
| 8 Away light 404 | Not the owner's | D9 "always labelled with the place". Use 400/404 per LOW. |

New owner questions the draft should add:
- The "Also good · why" home (H3b).
- Whether the best-bet reason is the region gloss or the place's own why (H3c).
- Whether the gone note follows the away origin (H1).
- Whether "Rated" becomes "Rating" (M8).

### F5 owner answers (2026-12-16: "defaults are fine")

1. The best bet opens selected on arrival on desktop and tablet only; never on a phone, and never over a
   door that already names a place (Find, Ask).
2. The reason under "Why it's the best bet" is the place's own why paragraph, with the region gloss
   as the line above it.
3. An "also" pick gets the same treatment under "Why it's also good".
4. The "Sunrise gone" note stays on home's sunrise (spec §4 unchanged); only the header follows the away origin.
5. The phone lens label stays "Rated" beside the "Any rating ⌄" button.
6. Directions: one maps link carrying only the place's coordinates (the drive point where the drive is
   measured to one), never the postcode.
Engineering items the review settled: "Times for another place ›" opens Find; Further ahead switches to
list + detail at ≥1024 px; the light popover is closed by `closeShellLayers`; `TodaysLightResponse.stops`
is deleted in F5c; an unknown away region shows its label alone, never home's times.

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

**For F5 (noted 2026-12-16):** the in-app lockup (`components/shared/BrandLockup.jsx`, used by
`WindowFirstShell`) still draws the film-perforation spine that the website handoff and the new icon
retire. F5's masthead work decides it (planner default: drop the spine, keep the wordmark), and its
Javadoc goes with it.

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
   `heat-5` wash; Poor `ink-3` (the app's STAND_DOWN word) on the stand-down hatch. (As built: the app has no tinted verdict wash, so the site's wash strength is its own: 6% in light and a lighter hatch, for 4.5:1.) The guide's chips
   must look like the app's, so DECISIONS 5 is replaced. Words stay "Worth it / Maybe / Poor", which is
   what the app says.
2. **The guide's colour keys switch with the theme.** `.ramp` (the score key) is the dark ramp today;
   under `prefers-color-scheme: light` it draws the light ramp from `palette.js`'s light stops (F4b), and
   `.ramp-night` the app's single aurora ramp in both themes (as built: F4c shipped one ramp with no light twin,
   `auroraLit.test.js`; a hairline in light). `.sw-tide` light `#0B6F93`.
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

- **Owner, 2026-12-16 (open questions answered):** the "Set a postcode" nudge is calmed to slate
  (`nudge` aliases `ink-2`, `nudge-2` aliases `ink`; lands in F4b). Defaults accepted: the lockup's
  film spine is dropped in F5; night-glow `#8E86D6` stays; unrated places are a hollow ring; the dark
  basemap keeps its sepia, light has none; the two golden ambers merge in F5.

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
