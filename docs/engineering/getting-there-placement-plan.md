# "Getting there" above the button, and a button that says where it goes (plan)

Status: **approved by the owner 2026-12-26, built 2026-12-26**. One PR. This is the last phase of `access-notes-plan.md` (§8).
Design: Claude Design hand-off, pictures in `docs/design/getting-there/`. Where this plan and a picture differ, **this
plan wins** (§1 lists every difference). All example places and text are invented; the repository is public.

## 1. What the owner approved

The design, with four changes: **(a)** the arrival time stays visible on the button; **(b)** a drive time is never
shown against a destination it was not measured to; **(c)** the public guide does not mention the access note, which
readers cannot see; **(d)** there is no `DECISIONS.md` here, so the decision goes in the documents in §7.

House rules settle two more points. Borders use `--color-edge` in both themes (the hand-off names a different token
for each theme, and a component rule never gets a `[data-theme]` selector). Chevrons are `shared/Chevron`, with its
own standard rotation; nothing else animates.

**Who sees what.** The button and the pinned foot change for **every** reader. The note and its signposts stay
**admin only**: a Pro or Lite reader makes no note request and is shown "More about this place", exactly as today.

## 2. The button (`utils/mapPlaceGo.js`, `MapPlaceActions.jsx`, `.wf-place-go*`)

**Destination.** The drive point whenever the place has one (finite `drivePointLat` and `drivePointLon`, and a
`drivePointName`), measured or not; otherwise the place's own coordinates. The name shown is that destination's: the
drive point's name, else the place's. `goDestination` returns the coordinates and the name together, so they cannot
disagree. The link still carries coordinates only.

**When the minutes may be shown.** `driveTo` (`useMapReach.driveToFor`) says the minutes were measured to a drive point.
The minutes fit the destination when `driveTo === drivePointName`, or when both are absent. If they do not fit (a place has a drive
point but the minutes are still to its pin, or the reverse), the button drops the minutes, the arrival **and** the leave
time: it reads "Directions".

| State | Label | Under it |
|---|---|---|
| Minutes fit, leave time known | `Leave by 06:51` (today's day word rule kept) | `Arrive 08:01, 1h 10min drive to Example village car park` |
| Minutes fit, no leave time (a night, High water) | `Directions` | `1h 10min drive to Example village car park` |
| No minutes, or they do not fit | `Directions` | `To Example village car park` |

One helper answers "do the minutes fit?", and **the card's head uses it too** (`MapPlaceHead.jsx` prints the bare minutes
under the name): when they do not fit, the head drops its drive. When they do, the head is unchanged. Accepted: a page
already open while an admin moves a drive point may pair old minutes with the new point until it is reloaded (the server
deletes stored minutes when the point moves).

`mapCallout`'s leave fact returns the arrival, the setup minutes and the event word as parts, not one string to be
parsed.

With no drive point the name is the place's own ("… drive to Example Farm shore"). The arrival comes first so that a
long name cannot cut it off.

- **Accessible name:** the visible words first, whole and in order (the label, then the line under it exactly as
  shown: WCAG 2.5.3), then what is only spoken: the miles (home origin only, and never for minutes to a drive point:
  today's rule), "arriving 20 minutes before sunrise" (only with an arrival), and "Opens maps in a new tab."
  The miles and "20 min before sunrise" leave the visible line.
- **Look:** label 16/800; under it 13/500, at most two lines (`-webkit-line-clamp: 2`, `overflow-wrap: anywhere`);
  padding 12/16, min-height 60, radius `--r-ctl`. ↗ (a 20px stroke icon, `aria-hidden`) at the right, level with the
  label. The navigation arrow is deleted. Amber and ink are unchanged.
- The words never suggest that a road, gate or path is open or safe.
- "Zoom to it" on a past window, and the Lite viewline offer, are unchanged.

## 3. Placement

**`MapPlaceBody.Rest`:** `AccessSection` moves from first child to **last**, after a hide's `ComfortDays` too.

**The phone sheet (`SheetBody.jsx`, `.wf-psheet-*`).** The order in the full view: first view, rating (past window),
toggle, rest, then the action **pinned** under a 1px `--color-line` rule. Everything above the action scrolls together.

- ⚠️ **Neither the toggle nor the action may remount when the sheet opens or closes**, or a keyboard reader loses their
  place. Keep one tree in both views: a wrapper round `first`, the rating and toggle, and `rest`, with the action after
  it. In the first view the wrapper is `display: contents` and today's squeeze rules apply (the middle gives way first);
  in the full view it is the scroller.
- ⚠️ `.wf-callout-body > * { flex: none }` comes later in `index.css` than the sheet's rules at equal specificity, so the
  wrapper's rule must be `.wf-psheet[data-view='full'] .wf-psheet-…` (`flex: 1 1 auto`, a real minimum height,
  `overflow-y: auto`) or the action will not pin. The rating and toggle block never shrinks below the toggle's 44px. The
  body is `overflow-y: auto` in both views, so nothing can clip out of reach; `mapCalloutClampCascade.test.jsx` asserts
  `hidden` today, and changing that assertion is deliberate.
- The scroller gains and loses its box, and a browser may restore its old offset: set `scrollTop = 0` in a layout effect
  on expanding, before a signpost does its own scroll.
- The first view keeps its cap, its contents and its order. The rating block of a past window must still be reachable at
  320 × 568, and nothing may be unreachable at 200% text: if the pinned action would leave too little room, the body
  scrolls as a whole.
- Opening lands at the top of the full view and keeps `aria-controls`, as today. A window step keeps the view.
- Check every reader of the sheet's height and scroller (`useSheetExpansion`, `useSheetPan`, `useFocusKeptInside`, the
  peek code, the cascade tests).

**The panel** already pins its actions; only the note's place changes.

## 4. The note (`place/PlaceAccessNote.jsx`)

- No box: a 1px `--color-line` rule above, 16px either side of it. Title "Getting there", `h3`, 16/700.
- **Before you set off**: always whole, never cut, with a 3px ink bar at its left and 12px in. Label 13/700, text 14/1.5.
  No colour, chip or icon: those belong to official warnings.
- **The other sections**: labels 13/600 `ink-2`, text 14 `ink`. They sit behind one disclosure row when there is a
  "Before" section and at least one other, or no "Before" and two or more. A single other section on its own shows open.
- **The row**: a real button, `aria-expanded`, full width, at least 44px high, 1px `--color-edge`, radius `--r-ctl`,
  13/600 `ink-2`, chevron right. Its label is made from the sections present, in `NOTE_SECTIONS` order: "Parking, outside
  those hours, tide". They open in place, above the status line. A new place starts closed; a window step keeps the state.
- Status line 11/500 `ink-3`, last. 12px between blocks, 4px from label to text.
- Loading and failure keep the title. Try again keeps its focus handling, live region and 44px height. No note draws
  nothing, the rule included. The source is never shown.

## 5. The signposts (admin, live window, note loaded)

Words: "Before you set off" when the note has that section, else "Getting there". Nothing with no note, while loading or
after a failure. The accessible name adds ": open the access note" (it starts with the visible words).

- **Marks.** The toggle (every reader) and both signposts carry `shared/Chevron`, ⌄ closed and ⌃ open, as drawn: the
  content opens below the button. `screen-spec.md` C3 gets a dated line for this, and for a signpost's ⌄ meaning "further
  down this card". When the toggle shows only "More", its accessible name is still "More about this place".
- **Phone, first view.** The 44px "More" row holds two buttons, 8px apart: "More ⌄" (fills the space, today's button) and
  "Before you set off ⌄" (its own width). With no signpost the row is the one button "More about this place", as today.
  The row never changes height when the note arrives, and the "More" node is never remounted. Pressing the second opens
  the full view, brings the note's title to the top of the scroller (instantly) and focuses it (`tabIndex={-1}`). The
  focus moves before `useFocusKeptInside` looks for the button that has gone. The full view has the toggle alone.
- **Panel.** One text button directly above the go button: 13/600, no border, `--side-ctl-h` high. Pressing it scrolls to
  the note's title and focuses it. It is hidden once the title has been reached in the panel's scroller (an
  `IntersectionObserver`). It is not drawn until the observer first answers, and always drawn where there is no
  `IntersectionObserver`. While it holds focus it stays, so scrolling cannot drop a keyboard reader on Close. The title is
  held by a callback ref (it remounts when a past window gives way to a live one). It lives in `MapPlaceActions`
  (`uiControlsU4Css.test.js` bars a button class in `SheetBody` and `PlacePanelContent`).
- **The read moves.** `useAccessNote` asks when the card opens for an admin on a live window, not when the block is
  drawn, so `askAccessNote` and `onDrawn` go. It asks only when a card is really drawn (`hasPlaceCard`; a hide's
  day mode, where `event` is null, counts as live). Once asked for a place it stays asked, so stepping onto a past window
  neither cancels nor repeats the read. `PlaceAccessNote.test.jsx`'s "not in the first view" case asserts no request, and
  changes.

## 6. Tests

Update the existing suites rather than adding parallel ones; remove assertions of what this replaces, never weaken others.

1. `mapPlaceGo`: every row of §2's table with and without a drive point; minutes to the pin while a drive point exists
   (Directions, no minutes, drive point's link and name); the reverse; away origin; night; Lite; day word; accessible name
   with and without miles.
2. The button: two-line clamp, ↗, no navigation arrow, new tab, one accessible name.
3. Phone sheet: the full view's order; the action outside the scroller; the toggle and action are the **same nodes** before
   and after opening; focus stays on the toggle after a press; past window; day mode.
4. `Rest`: the note is last and the reason comes before it.
5. The note: typical, one section, "Before" plus one, two without "Before", 600 characters, loading, failed, none; the
   row's label and `aria-expanded`; closed again on a new place.
6. Signposts: words, absence (Pro, Lite, past, loading, failed, no note), focus on the title, the panel's hiding.
7. One note request per place for an admin on open and across window steps; none for Pro, Lite or a past window.
8. E2E smoke, where the seed allows: at 390, 320 and 1280, no sideways overflow, the action in view in both views.

**Browser checks:** scroll, collapse and reopen lands at the top; 1280, 768, 390 and 320; light and dark; admin and Pro; first and full view; short phone 320 × 568;
200% text; long destination; past window; a hide; stacked over Ask; keyboard only.

## 7. Documents

`screen-spec.md` (§6.4's place panel, place card and phone sheet bullets; C4 if it words the action),
`reference/map-tab.md`, `one-place-card-plan.md` §5 (a dated amendment), `access-notes-plan.md` (status, and a pointer here
from §5 and §8), a decision line in `reference/architecture-decisions.md`, and `changelog.d/`.

Public guide: only `landing/guide/map.html`'s sentence about the main button, and only as far as it is no longer true.
Read `website-editorial-guide.md` first; do not rewrite anything else. Images that show the old button are listed in
`landing-screenshots-to-replace.md`, not retaken here.

## 8. Review

One independent review of the plan against the code (2026-12-26). It found the pinning rule that loses on order, content
that could clip out of reach at 200% text, a possible stale scroll offset, the head contradicting the button, and a drive
point test that was too weak. All are folded in above.

## 9. Not in this change

Who can see the note, its editor, ratings, the verdict, the window row, what "Leave by" adds up (the walk from the car is
still not counted), the This week cards, Ask, any backend code, and the parked tidal causeway plan.
