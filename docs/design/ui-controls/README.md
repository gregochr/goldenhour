# Handoff: UI controls standard (U1–U4)

## Context (owner, 2026-11-28)
"Why do we have inconsistent Close artefacts? Please do an audit of the whole UI for inconsistent controls and suggest some standards to be complied with." His screenshot of the map shows two different close controls at once: the map view's small bordered ✕ (top right) and the map card's bare ✕.

The audit covers `frontend/src` at `e19bb2d` (just after v2.42.6). The visual standard is `UI Controls.html`, with section shots in `screenshots/`.

## Why it happened
There is **no shared close, disclosure or button primitive**, and **no tokens** for radius, control height or type size. `shared/Modal` and `BottomSheet` deliberately leave the close to each consumer, so every panel drew its own, each one reasonable on the day. What **is** consistent shows the fix works: the bookmark (`shared/FavouriteToggle`, 3 surfaces), the guide door (`GuideLink`, 21 uses) and `Modal`'s focus, Escape and Back handling.

## Audit

### Close: about 30 controls, 14 classes, 7 sizes, 4 shapes, 5 words
| Surface | File | Today |
|---|---|---|
| Map view | `MapScreen.jsx` | ✕ mono 10.5 px in a 32 px bordered square (`.wf-map-screen-close`) |
| Map card | `map/MapCallout.jsx` | bare ✕ 13 px, no box (`.wf-callout-close`) |
| Ask dock, guide panel | `ask/AskDock.jsx`, `guide/GuidePanel.jsx` | ✕ 13 px in 32 px, no border (`.wf-ask-dock-x`, `.wf-guide-x`; duplicate rules) |
| Region drilldown, window panel | `map/MapRegionPanel.jsx`, `map/MapWindowPanel.jsx` | `&#10005;` 11 px mono in 24 px bordered (`.wf-land-x`) |
| Location sheet, area sheet, spot sheet | `LocationFourDaySheet.jsx`, `AreaSheet.jsx`, `WindowSpotSheet.jsx` | text **"Close · Esc"**, bordered (`.wf-sheet-x`) |
| Best bet panel, warning panel frame | `map/MapInfoPanel.jsx` | text **"Close"**, 44 × 32, radius 4 |
| Aurora banners | `AuroraBanner.jsx` ×2, `LiteAuroraBanner.jsx` | ✕ 16 px in 44 px bare |
| NLC banner | `NlcSightingBanner.jsx` | ✕ `.nlc-x` (own rule) |
| Phone Ask peek | `map/MapPeekAsk.jsx` | ✕ in 44 px radius 12 bordered, **and it means "New conversation" once settled** |
| Bottom sheet | `BottomSheet.jsx` | `&#x2715;` in a **round** 32 px |
| Screen note, Your places hint, undo toast, Find note | `ScreenNote.jsx`, `YourPlacesRow.jsx`, `shared/UndoToast.jsx`, `MapView.jsx` L7767 | ✕ at 24, 30, bare and bare |
| Viewline upsell | `MapView.jsx` L8251 | own `.wf-viewline-upsell-dismiss` |
| Run progress, chunk error, Sky Eval check | `RunProgressPanel.jsx`, `shared/ChunkErrorBoundary.jsx`, `skyeval/RunCheckPanel.jsx` | text "Dismiss" / "Close" in three styles |
| Upsells | `ask/AskUpsell.jsx`, `map/TideUpsell.jsx`, `MapPeekAsk.jsx` L343 | "Not now" (correct: it declines an offer) |

Labels are inconsistent too: "Close", "Close the map", "Close Ask", "Close this panel", "Close the drilldown", "Dismiss", or none (the text buttons).

### Expand and collapse: 5 conventions over about 20 sites, some contradictory
- **▾/▴, either way round.** `map/MapTopicStrip.jsx` shows ▾ when **open**; `map/MapCallout.jsx` L1309 and `map/MapBestBetWhy.jsx` show ▾ when **closed**; `map/MapRegionPanel.jsx`, `scheduler/JobNextFires.jsx` and `map/OutcomeAdminList.jsx` follow the callout.
- **"Open ▴" with words:** `MapTopicStrip.jsx` L442, `MapTideStrip.jsx` L668, `WindowComingUpEntry.jsx` L771 (aria-label "Close"/"Open").
- **▸/▾ tree:** `WindowFirstHeatStrip.jsx` (quiet days), `data/DataGrid.jsx`, `DispositionBreakdown.jsx`, `runs/JobRunSections.jsx` L243.
- **▲/▼:** `runs/JobRunSections.jsx` L344, and mixed **▲/▾** in `LocationFourDaySheet.jsx` L724.
- **Drawn SVG chevron:** `map/MapWarningChips.jsx` (M1, new).

### Going somewhere: → and › both mean "go"
- `›`: "Four days here ›", "Hour by hour ›", Ask's "Plan this ›", `WindowControl`, `TideFitBlock`.
- `→`: 14 sites, including "Show on map →", "◍ Open on map →" (`WindowSpotCard`), "Run detail →", "Open … in Runs →", the lens bar, lanes and `AreaSheet`. "poor → worth it" is a range, not navigation, and stays.
- `↗` for external links is consistent (Met Office, guide "Open in new tab ↗", PR runs).

### Help ?
`GuideLink` is used 21 times, at **3 sizes** via per-place overrides (24 px base; 20 px in `.wf-lens` and `.wf-sec-bar-week` on a phone; plus the 28 px look in the warning lane). Ask's `AskDock.jsx` L159 and `AskSheet.jsx` L83 draw their **own** ?.

### Buttons, chips, segments
- Actions are drawn as **pills** in some places (map card "Zoom to it" / "Show in This week") and as **boxes** in others ("Open ▴", sheet buttons). Operations uses Tailwind `btn-primary`/`btn-secondary` (85 uses) with its own sizes.
- **Three segmented controls:** `.wf-seg`, `.wf-sheet-seg` and `.wf-map-peek-tide-seg-group`.
- Toggles: 50 `aria-pressed` and 11 checkboxes (settings forms, fine), 2 radiogroups and no switches. That's acceptable; it just needs to be written down.

### Tokens: none
`index.css` has **17 border-radius values** (0 to 14, 50%, 999), **11 control heights** (20–48 px), and **23 font sizes from 7 to 28 px**, with **39 rules under 9 px**. In JSX there are 15 arbitrary `text-[Npx]` sizes and 7 `rounded-*` variants.

## Standards (to add to `screen-spec.md` §3 as "Controls", and to `UI Controls.html`)

**C1, Close.**
- One `shared/CloseButton` component: a drawn ✕ (14 px, stroke 1.6) on a 28 px square, radius 8, no border, a `surface-light` hover tint and the gold focus ring.
- Target at least 32 px on a fine pointer and 44 px on a coarse one (via `::after`).
- It is always the **last item in the surface's header**.
- Label `Close <surface name>`, tooltip `Close (Esc)`.
- The `size="s"` variant (22 px) is for notes, banners and toasts, labelled `Dismiss <what>`.
- **A ✕ only closes.** Ending a conversation, clearing a selection or cancelling a run uses a labelled button.
- Upsells keep **"Not now"** (a quiet button). Forms and confirmations keep **"Cancel"**.
- No text "Close" or "Close · Esc" buttons.

**C2, Header order** for every panel, sheet, dock and dialog: `‹ Back to <where>` (only when stacked) · title · icon actions (bookmark, help) · ✕. Escape closes the topmost layer, as today.

**C3, Marks: one meaning each.**
| Mark | Means | Drawn as |
|---|---|---|
| Chevron ⌄ / ⌃ | expands **in place**; the whole row is the button; `aria-expanded` | `shared/Chevron` SVG, rotating 180° (150 ms, none under reduced motion) |
| Chevron › rotating to ⌄ | tree rows (Runs, DataGrid, Operations) | same SVG, −90° to 0° |
| Caret ▾ | opens a **menu or popover** (Regions, Filters, the verdict pill) | `shared/Caret`, 8 px filled |
| › | goes to another view in PhotoCast | text glyph after the label |
| ↗ | leaves PhotoCast, new tab | text glyph |
| ‹ | back | text glyph before "Back to …" |
| ↑ / ↓ | table sort, with `aria-sort` | text glyph |

- A panel docked to the **bottom** that opens upward shows ⌃ closed and ⌄ open: the chevron points where the content moves.
- **No "Open"/"Details"/"Show" word** next to a chevron; the row names its content.

**C4, Buttons.**
- Three kinds: **primary** (gold fill, at most one per surface), **secondary** (1 px `border-light`), **quiet** (text, hover tint).
- One height: `--h-ctl`, 34 px on a fine pointer and 44 px on a coarse one. Radius `--r-ctl` 9 px.
- **Pills are for chips, filters, toggles and status only, never actions.**
- Operations' `btn-primary`/`btn-secondary` are restyled onto the same tokens and kept as classes.

**C5, Choice controls.**
- On/off: a chip with `aria-pressed`.
- Pick one of N: **one** segmented control (`.wf-seg`, radiogroup semantics); fold `.wf-sheet-seg` and the tide segment into it.
- Checkboxes only in forms.

**C6, Help.** Always `GuideLink`, at two sizes only: default 24 px, and `compact` (16 px drawn, 24 px target). The size is a prop, not a parent override. It sits after the thing it explains, never alone on a line. Ask's two hand-drawn ? become `GuideLink`.

**C7, Tokens** (custom properties in `index.css`, used by Tailwind arbitrary values or classes):
- **Radius:** `--r-badge` 4 · `--r-ctl` 9 · `--r-panel` 12 · `--r-pill` 999 · 50% for round icons. Mapping: 1–3 → 4; 5–8 and 10 → 9; 11–14 → 12.
- **Height:** `--h-ctl` 34/44 · `--h-chip` 28 · `--h-row` 36. No hit area under 24 × 24 (SC 2.5.8).
- **Type:** `--fs-kicker` 10 (mono 600 caps) · `--fs-meta` 11 · `--fs-row` 12.5 · `--fs-ctl` 13 · `--fs-read` 14 / 1.5 · `--fs-title` 16 · display 20+ (Newsreader, headings only). **Nothing under 9 px**; 9 px only for uppercase mono badges. Mapping: 7–8.5 → 9 (badges) or 10; 9.5 → 10; 10.5 → 11; 11.5 and 12 → 12.5; 13.5–15 → 14; 15.5–18 → 16.
- The phone keeps its own rules where they exist for a reason (16 px inputs; 44 px targets), via `(pointer: coarse)` and `useIsMobile`, as in the map card handoff's K6.

**C8, Enforcement.** Add a Vitest guard, `src/__tests__/controlsStandard.test.js`, that scans `src/components/**/*.jsx` **text and string literals** (not comments) and fails on:
- raw `✕`, `×` as a close, `&#10005;`, `&#x2715;`;
- `▾ ▴ ▸ ▲ ▼` outside `shared/Caret`, `shared/Chevron` and the sort header;
- `→` outside an allowlist (the legend's range);
- `font-size` under 9 px in `index.css`;
- a new `border-radius` literal not in the token set.

It keeps an **explicit allowlist with a reason per entry**, and shrinks it phase by phase until it's empty or principled. Add one line to `CLAUDE.md`'s cross-cutting invariants: "Controls follow `screen-spec.md` §3 Controls; `controlsStandard.test.js` enforces it."

## Phases (one PR each, in order)
1. **U1, primitives, tokens and guard:**
   - `shared/CloseButton`, `shared/Chevron`, `shared/Caret`;
   - `GuideLink size`;
   - the token properties;
   - the guard test with today's full allowlist;
   - the screen-spec §3 "Controls" section and the CLAUDE.md line.
   No visual change yet, beyond Ask's ? becoming `GuideLink`.
2. **U2, close and header order:**
   - migrate all the closes (table above) to `CloseButton` and C2 order;
   - split the phone Ask peek's ✕ into ✕ (close) plus a labelled "New conversation";
   - delete the 14 bespoke close classes;
   - empty the allowlist's close entries.
3. **U3, marks:**
   - migrate every disclosure to `Chevron`/`Caret`, removing "Open ▴" and "Details";
   - turn in-app → into ›;
   - fold the three segmented controls into one;
   - empty those allowlist entries.
4. **U4, buttons and tokens:**
   - map radius, heights and type sizes onto the tokens, surface by surface (map, This week, sheets, Ask, Operations last);
   - remove sub-9 px sizes;
   - turn action pills into 9 px-radius buttons;
   - the guard's radius and font-size checks go strict.

Keep a before and after screenshot pair for each surface in each PR.

If the map card handoff (K1–K6) lands first, its panel already follows C1–C4. If it lands after, it builds on U1's primitives.

## User guide and landing
- Guide copy that names the old controls changes in the phase that changes them. Today that's:
  - "Close · Esc" and "Open ▴" wording;
  - ▾/▴/▸ in `map.html`, `this-week.html`, `night-sky.html` and `further-ahead.html`;
  - ✕ mentions are fine.
  Grep `landing/guide/*.html` for `Open ▴`, `Close · Esc`, `Details`, `▾`, `▴`, `▸` in each PR.
- Retake any guide shot where a migrated control is visible, from a local build (illustrative data, "development build" caption, webp at 2×). Each PR lists the shots it retook.
- Landing: retake the hero and feature shots once U2 and U3 have landed, if they show a changed control.

## Acceptance
- Every close in the app is `CloseButton`, last in its header, labelled `Close …` or `Dismiss …`; no text close buttons remain.
- No control glyph outside the primitives (the guard passes with an allowlist of principled entries only).
- One segmented control; `GuideLink` at two sizes; no font under 9 px; radius and heights only from tokens.
- axe passes, and every target is at least 24 × 24 (44 on coarse pointers where it was before).
- Desktop and phone screenshots per surface in each PR; the guide updated in the same PR.

## Files
- `UI Controls.html`: the standard, today against standard.
- `screenshots/`: `c1-close.png`, `c2-disclosure.png`, `c3-buttons.png`, `c4-tokens.png`, `all.png`
- `CLAUDE_CODE_PROMPT.md`
