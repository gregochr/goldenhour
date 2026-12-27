# Map view header: name the best place it rates

**Status:** planned 2026-12-01. One PR, frontend plus docs.

## 1. The defect

On 1 Dec 2026 the map view for Thursday's sunrise read, top left:

> Thursday sunrise · Poor 5★ · blue 07:24–08:07 · golden 08:07–09:13

over a view of Hadrian's Wall whose places top out at 4★. Three figures, three different subjects, none named:

- **Poor** is the top region's average verdict (`card.verdictLabel`).
- **5★** is `card.bestRating`: the single best place in the WHOLE window (any region, any distance), served by
  `BriefingWindow.bestRating`. It was not in view.
- **blue / golden** are for `card.bestReach`, the best place *within reach*, whose name is screen-reader-only.

`windowFirstCards.js`'s module comment already says the word "spot" is what lets "Poor" and a best star be two
facts instead of a contradiction. The map header drops that word and the place.

The header also departs from `screen-spec.md` §6.4 D4, which specifies `best 4★ within 45 min · blue … · golden …`:
the best place **within reach**, the same place the light times are for. And the public guide (`landing/guide/map.html`)
already says the light is "at the place the header names".

## 2. The change

The header's best fact becomes the Plan card's own Best line: the best place within reach, **named**, with its star,
and the reach tier when there is one. Star, name and light then describe one place.

1. **One derivation.** `MapView.jsx` (~line 4353) stops publishing `headerCard.bestRating` and publishes what
   `bestReachLine(headerCard)` (`WindowFirstHeatStrip.jsx:359`) already returns for the Plan card's Best row:
   `rating`, `value` (the place name, or `no clear pick` when withheld) and `spoken`. Only the named and withheld
   cases are published; every other `bestReachLine` outcome (beyond reach, nothing in reach, not scored, Lite's
   "None of your sub-regions…", a `null` row) publishes no best fact, and the header says nothing there (it used to
   show the window star). Never re-word or re-derive: `bestReach` is the licensed pick (`bestReachOf`).
   `card.bestRating` stays on the card (quiet-day fold, Plan cards, the window control's `N★ best`).
2. **The reach clause (spec D4).** When `card.reachMeasured && card.reachLimitMinutes != null`, append
   `within <formatDriveDuration(reachLimitMinutes)>` (the same fields and formatter `verdictBeyondReach` uses for
   "beyond 45 min"); otherwise no clause. This keeps the header's best distinct from the window control's
   window-wide `N★ best`. Visible: `best 4★ Sycamore Gap within 45 min`; spoken: `bestReachLine`'s `spoken` plus
   `, within 45 minutes` (match the existing spoken form of drive durations if one exists).
3. **Publish primitives or memoise** the best object (as `headerLight` already is) so the publish effect
   (`MapView.jsx:4382`) does not fire on every render.
4. **Light place.** `MapView` decides whether the light place is the best place: compare `headerLightWho` with
   `bestReach` by `locationId`, falling back to name when an id is null; only when `headerLight` is non-null.
   Publish it as `light.atBest` (boolean). `MapScreen`:
   - `atBest` true: no place text on the light facts (the best fact names it);
   - `atBest` false: a visible `at <place>` fact (testid `map-screen-light-place`) immediately before the blue
     fact, after confidence, so it does not read as qualifying the best;
   - the per-window sr-only ` at <place>` is **deleted** in every case (it would otherwise speak the name 2–3 times).
     Update `frontend/src/test/e2e/smoke/lens-collapse.spec.js:268`, which asserts ` at \S` (E2E smoke is a required check).
5. **`MapScreen.jsx`** renders the best fact (testid `map-screen-best` kept): star glyph `aria-hidden`, the spoken
   text sr-only; withheld (`no clear pick`) in muted ink. Long names wrap (the facts line already `flex-wrap`s);
   never truncated. PropTypes/JSDoc for the new `info` shape; update `context/MapScreenContext.jsx:11`'s documented
   `publishHeader` shape.
6. **Lite.** A shaped body's `bestReach` is the reader's own sub-region places, which the Plan card already names;
   Lite gains a best fact where `bestRating` gave none. No reach clause for Lite (no tier).
7. **Phone.** The phone facts line also ends with the origin button (`MapScreen.jsx:219`). Verify at 375px in the
   browser with the longest place name ("Steel Rigg & Winshield Crags") and a selected different place.

## 3. Docs in the same PR

- `screen-spec.md` §6.4: header reads `best 4★ <place> within 45 min`; the clause only with a measured drive and a
  finite tier; a selected place's light is named `at <place>`.
- `docs/engineering/reference/map-tab.md` "Frame and header (D12)": the `publishHeader` shape, the best fact, the
  light-place rule, the sr-only clause gone.
- `landing/guide/map.html` lines 49 and 59: "with its verdict, best rating and confidence" becomes
  "with its verdict, the best place within reach and its rating, and the confidence". Minimal edit only; read
  `docs/engineering/website-editorial-guide.md` first. No screenshot retake in this PR.
- `changelog.d/20261201-map-header-best-place.md` (`### Fixed — …`).

## 4. Tests

- `MapScreen` unit: best text and spoken text, with and without the reach clause; withheld; absent; light-place fact
  only when `atBest` is false; no sr-only ` at ` clause anywhere.
- `MapView` publish: named → best; withheld → no clear pick; beyond / nothing in reach / not scored / Lite empty
  (`picksScoped`) → no best; night / past / filler → nothing; a selected place different from the best → light for
  it with `atBest: false`; the same place selected → `atBest: true`; a selected place with no score row → no light
  and no `at`; a past window with a place selected → light with `at`; `bestReach.locationId` null → name fallback.
- `WindowFirstShellMapView.test.jsx:238` (`5★`) updated, with a fixture where the window's `bestRating` and
  `bestReach.rating` differ, proving the header reads the latter.
- Lite fixture: a best fact naming a sub-region place, no reach clause.
- Phone and desktop both render the fact.

## 5. Out of scope

- The Haiku Far-Term rating split along the Wall (same day): a model question, tracked separately.
- The window control's "POOR everywhere" and its own `N★ best` column.
