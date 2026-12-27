# Access notes: how to get to a place, and what could stop you — build plan

Owner request, 2026-12-26: use guidebook directions for PhotoCast's locations, in PhotoCast's own words, **admin only
to start**. Base: `main` @ 782d57d. Status: plan, reviewed
(2026-12-26, one adversarial reviewer; ten findings, all folded in), approved by the owner to build, both phases
(2026-12-26).

## 1. The question

"Leave by 06:13" gets a reader to a place's drive point. It does not say that the car park gate is locked until
08:30, that the walk takes 20 minutes, or that the charge is coins only. PhotoCast holds none of that today: a
location has only its drive point (V221), and Ask declines parking and access questions.

An **access note** is a short text per location that answers it. Admins write and read it; nobody else is served it,
or told it exists.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | **Admin only, enforced by path.** Everything is under `/api/admin/location-notes`, which `SecurityConfig` already gates and `HttpCachingConfig` never revalidates. No field is added to `LocationDto`, `LocationEntity`, the briefing or any other payload. |
| D2 | **⚠️ No real note in this repository.** It is public. No note text, guidebook title or scan goes into a migration, seed, fixture, test, screenshot, plan, commit or PR. Notes live only in the database. Tests and docs use the invented place in §3. |
| D3 | **Four optional sections, in a fixed order**: *Before you set off* (what could spoil the trip), *Parking*, *Outside those hours*, *Tide*. Plain text, no markdown or links, 600 characters each. An empty section is not drawn. |
| D4 | **A note says whether we checked it.** `checked_on` is a date or null. The server words it (`statusLine`): "Not checked by PhotoCast yet" or "Checked by PhotoCast, 14 March 2027". Editing the text does not clear the date; the form shows both together. |
| D5 | **The source is a private field**, "Where this came from", shown only in Operations and never on the map card, so it cannot follow the note out if notes are opened later. |
| D6 | **No gate times, walk minutes or coordinates as data yet.** They matter only when Leave by uses them (§7), and that phase should shape them. |
| D7 | **"Leave by", "Directions", drive times, ratings and Ask are unchanged.** Ask still answers that it has no parking information: true for every reader it serves notes to, which is none. |
| D8 | **No public copy changes** (landing, FAQ, guide) while notes are admin only. |

## 3. How a note is written

The voice is the user guide's (`website-editorial-guide.md`): warm, plain, British English, speaking to "you". Shorter
than page copy, because it is read beside a forecast someone is acting on. An invented example:

> **Before you set off**: The gate to the shore is locked overnight and usually opens at around 8:30am, so you'll need
> another way in for most sunrises.
> **Parking**: In the daytime, park at Example Farm. There's a small charge, so bring some coins.
> **Outside those hours**: Leave the car in Example village and follow the coast path. Allow around 20 minutes, and
> take a torch.
> **Tide**: High water suits the old fence running into the sea.

Rules:
- **Facts only, in our own words.** Never the author's sentences, descriptions or photographs. Rewording does not
  settle everything: reusing a whole book's choice of places and tips can still be a problem, so a book is a starting
  point for places PhotoCast **already has**, not a list to work through.
- An author's favourite viewpoint goes in only if the owner would choose it independently.
- Name a feature and its tide; never say where to stand or how to compose (editorial rule 8).
- Lead with whatever could spoil the trip. Hedge what changes ("usually", "around"). Leave out old prices.
- Never imply a visit that did not happen. No tidal crossing or cut-off advice: that needs its own safety decision.
- `checked_on` is set only after a visit, or confirmation from the landowner or operator.

## 4. A1 — storage, endpoints and Operations (one PR)

**Migration** (next free number; V243 at the time of writing), additive:

```sql
CREATE TABLE location_access_note (
    location_id   BIGINT PRIMARY KEY REFERENCES locations (id) ON DELETE CASCADE,
    before_text   VARCHAR(600),
    parking_text  VARCHAR(600),
    other_hours_text VARCHAR(600),
    tide_text     VARCHAR(600),
    source        VARCHAR(200),
    checked_on    DATE,
    updated_at    TIMESTAMP WITH TIME ZONE NOT NULL
);
```

**Backend**
- `LocationAccessNoteEntity`: assigned id, no association to `LocationEntity`, so no location read can serialise it.
  `updated_at` is an `Instant` set from the injected `Clock` (production validates the schema, so the pairing matters).
- `LocationAccessNoteService`: trims; blank becomes null; rejects (400, with the field named) a section or source over
  its limit, a note with no section filled, and a `checkedOn` after today (`ForecastHorizon.today`, injected `Clock`).
  Validation throws `IllegalArgumentException`, not `@Valid`, whose handler names no field. An unknown location is
  `NoSuchElementException` (404) on **all three** methods: local H2 has no foreign key to catch an orphan.
- `AdminLocationNotesController`, `@PreAuthorize("hasRole('ADMIN')")`, `/api/admin/location-notes`:
  - `GET /{locationId}`: 200 with the note and `statusLine`; **204** when there is none (normal, so not a 404).
  - `PUT /{locationId}`: creates or replaces the whole note, 200 with it as stored. Last write wins.
  - `DELETE /{locationId}`: 204, also when there was none.

**Frontend**
- `api/locationNotesApi.js` (204 becomes null) and `hooks/useLocationNote.js`: loads by location id, drops a reply for
  a place no longer selected, and exposes loading, failed, save and remove.
- `components/locations/LocationNoteSection.jsx`: a **Getting there** `PanelSection` in `LocationPanel`, after Place.
  It shows the sections, status line and source, or "No access note yet", with Edit or Add.
- Editing happens in place in that section, with its own Save and Cancel, not in `LocationEditForm`: a note must not
  ride a location save, which can fail on a drive route. A failed load offers Try again and **never** the empty form,
  which would overwrite a note not seen. The date input's `max` is the real date, not `appNow()`.
- **Escape and Back must not eat the draft.** `LocationManagementView` owns a `noteEditing` flag, cleared in
  `useSelectionReset` and `closePanel`, and the form carries `PANEL_EDIT_FORM_ATTR`. Escape and the phone's back bar
  cancel the note edit first and close the panel second, as the location edit does. Escape does nothing while a save
  is out.
- While the note form is open, Shooting's and Drive to's Edit are not drawn: either would unmount it. Another row, ✕,
  the scrim and browser Back discard the draft, as they do for the location form.
- **Saving.** While a save or remove is out, fields are `readOnly`, Save is `aria-disabled` and a second press is
  ignored. A failure keeps what was typed and shows the server's sentence. If the section has gone when it lands, it is
  reported through `placeNoticeSender()` under `location-note:{id}`, naming the place (never the `location:{id}` key,
  which a location save clears). A failure with no answer (`noAnswer`) says the note may have been saved.
- **Focus:** Edit or Add focuses the first field; Cancel and a good save return to the Edit or Add button; Remove lands
  on Add. Kept local, not in the view's `focusKey`, which would focus the panel title.
- A successful save or remove bumps a module-level version (`useSyncExternalStore`, as `utils/placeWrites.js` does) that
  `useLocationNote` keys on, so the map, which stays mounted while hidden, reads the note again.
- Remove goes through `ConfirmDialog`.

**Tests**
- `@WebMvcTest`: ADMIN succeeds; PRO and LITE get 403 and anonymous 401 on all three methods; 200/204/400/404.
- Service: trimming, each limit at 600 and 601, all blank, `checkedOn` today and tomorrow across the UK midnight.
- `HttpCachingConfigTest`: the path is never filtered.
- `LocationDto`'s record components include no note field (a mocked controller test would prove nothing).
- Testcontainers migration test (CI only): the table, the cascade, one note per location.
- Vitest: view, add, edit, cancel, remove, failed load, failed save on screen and after moving on, a late reply after
  changing location, focus after each mode change, Escape from a textarea, a button and the page body, and a draft that
  survives the location being turned off mid-edit.
- `LocationPanel.test.jsx`'s two pinned heading lists gain "Getting there" after "Place"; suites that render
  `LocationPanel` mock `api/locationNotesApi`.

**Docs in the PR:** `api-endpoints.md`, `database-migrations.md`, `platform.md`, `changelog.d/`.

## 5. A2 — the map's place card, admin only (one PR)

*2026-12-26: where the block sits, when it is read and how it looks are now `getting-there-placement-plan.md`'s.*

- A **Getting there** block (`components/map/place/PlaceAccessNote.jsx`) at the top of `Rest` in `MapPlaceBody`, so the
  docked panel shows it in its scroller and the phone in its full view. The phone's first view is capped at 55% and is
  left alone.
- It draws the sections and `statusLine`. **Never the source.**
- Shown whenever `!event?.past`: sunrise, sunset, astro, aurora, High water, and day mode (where `event` is null).
- **The read lives in the parent.** `useLocationNote` is called in `usePlaceBodyState`, beside `useSlotRatings` (the
  pattern to copy), and passed down in `state`. It asks when the block is first drawn for a place, then holds the
  answer until the place or the note version changes. `Rest` is unmounted while the phone sheet is collapsed and the
  block goes on a past window, so a read inside the block would repeat each time.
- The block is mounted only when `isAdmin`. A Pro or Lite reader's client makes no request and draws nothing: no
  pill and no upsell for something they cannot have.
- While loading it shows one quiet line; no note draws nothing. A failed load says "Couldn't load the access note"
  with Try again; it must never look like
  "no note".
- `screen-spec.md` ("The place card's content") gains one sentence, and `map-tab.md` a paragraph.
- **Tests:** admin, Pro and Lite (assert no request for the last two); past window; High water; hide; More, Less, More
  makes one request; live, past, live makes one request; a save in Operations makes the map read again; changing place
  drops a late reply; the source never appears.
- **Seen in a browser** at 1280, 768 and 390px, admin and Pro, before it lands. Screenshots use the invented note.

## 6. Getting the books in (no code)

1. The owner sends page photos for places already in PhotoCast, in batches of about five.
2. The session returns drafts in §3's voice, **in chat only**, listing anything unreadable, dated or left out.
3. The owner corrects them, then pastes each into Operations → Places → Locations → Getting there.
4. Where a gate or walk makes the pin a poor destination, the owner sets the drive point, which exists today.

If pasting becomes a chore after 10 or 15 places, a batch paste with a preview is a small later phase. It is not built
on a guess.

## 7. Later, each needing the owner's decision

- **Opening notes to readers**: per location, checked ones first. Needs a `published` flag, a decision on Lite or Pro,
  its own endpoint without `source`, and a fresh look at §3's copyright rule for each note.
- **Leave by with the walk**, and **a warning when the gate is shut** for that sunrise or sunset. These need walk
  minutes and seasonal opening hours as data, and the arithmetic belongs on the server.
- **Ask** answering access questions: only from published, checked notes, and its safety refusals stay.

## 8. Last phase: "Drive to here" (owner request, 2026-12-26)

Built last, after A2 and the tidal causeway warning (its own plan). It gets its own short plan and review first.

**Wanted:** a clear button on a place that opens the reader's maps app, routed to the actual parking spot.

**What exists:** the place card's one primary link ("Leave by 06:13", or "Directions" with no measured drive) already
opens a maps URL. It goes to the drive point when the minutes are measured to one, else to the pin, which can be a
beach or a headland with no road.

**To settle in its plan:**
- **Where the parking spot is held.** Recommended: the existing drive point, set to the car park, so the drive time,
  "Leave by" and the button all mean the same place. A second parking coordinate could disagree with them.
- **One button or two.** `screen-spec.md` allows one primary action on the card. Recommended: keep it one, and make its
  words say where it goes ("Drive to <parking place>").
- **Shut gates and tidal roads.** The button must not read as an all-clear. It follows the causeway warning for that
  reason.
- **Who sees it.** Directions are already open to every role; the access note stays admin only.

**Design pass (owner, 2026-12-26):** the "Getting there" block, the tidal causeway warning and this button share the
same small space on a phone, so they go through a design pass together, from real A2 screenshots (invented note only).
Operations is left out: only admins see it. Tweaks to the block and the button are built in this phase. The causeway
warning is built earlier, so its design is settled before that build starts.

**Designed, approved and built 2026-12-26** from `getting-there-placement-plan.md`, which replaces the points above.
