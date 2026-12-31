# PhotoCast: night navigation, Part B (Sun | Night)

After Part A has landed. Against `main` at that point. Design canvas: https://claude.ai/artifact/NU4QM663Gh632yTtt35rxi. Mocks in `mock/` (screenshots of the boards and their `.dc.html` sources); the current app in `before/` (the owner's 31 Dec recording and its frames).

No feature flags. Delete anything this replaces: code, CSS, tests and docs. Every change ships with tests, user guide text and screenshots, landing page screenshots, docs and a changelog line.

## Why

Today one arrow sequence mixes sunrise, sunset, astro and aurora, so its rhythm changes from day to day: tonight goes sunset, astro, aurora, then tomorrow's sunrise; later days have only sunrise and sunset. The Aurora card opens tonight's sunset; the Meteors card under "Sunday night" opens Sunday's 15:51 sunset. Aurora is both a window and a chip. Nights have no header best, and List is disabled. Astro uses the light base map, where its many Worth it places turn the map solid coral.

## 1. The Sun | Night switch

- A two-way segmented control, `Sun | Night`, a radio group (arrow keys move between them). It **replaces the kind chip** in `WindowPill` (Sunrise / Astro / Aurora), so the header gains no control. Desktop: before ‹ in the window control. Phone: first in the picker row; the pill shrinks to the time ("15:48 ⌄"), since the title already names the day and kind.
- The Night segment names the night's event from Part A's `nightEvent`: "Night · Aurora", "Night · Meteors", "Night · Noctilucent cloud", with the event's icon. No event: "Night". Never a dot. At 320 wide, icon and "Night" only; the event stays in the accessible name ("Night, aurora forecast tonight").
- In Sun, the Night segment names the event of the night of the **date shown**.
- **Switching keeps the date.** Sun → Night opens the night of the date shown (from Friday's sunrise or sunset, Friday night). Night → Sun returns to the Sun window you left if the date hasn't changed, otherwise that date's sunset.
- The map **always opens in Sun** on the next window (owner decision). Night only when a card sends you there or you tap it.

## 2. Two arrow sequences

`utils/mapEvents.js` asks four questions per date (sunrise, sunset, astro, aurora). Replace that with two sequences:

- **Sun:** sunrise and sunset on every date, to the forecast horizon, exactly as solar rows work today (D-13 unchanged). No night rows.
- **Night:** one row per night, tonight to the fourth night (Part A scores four). Dark-sky readers (`darkSkyNights`): every night. Event-only readers (`nightSkyEvents` without `darkSkyNights`): only nights with a `nightEvent`. Neither: the Night segment is hidden.
- **First and last.** ‹ disabled on the first upcoming window, as today. In Night, › disabled on the last night, with the description "Nights are forecast four days ahead".
- **Event-only reader, no event in four nights:** Night opens on a note: "No night-sky events in the next four nights." with a link "Show dark-sky forecast", which shows tonight's dark-sky map for this visit only.
- The window dropdown lists the current mode only. Night rows: "Tonight · Aurora · Maybe", "Fri 1 · Dark sky · Maybe", "Sun 3 · Quadrantids · Worth it", "Sat 2 · Not scored yet".
- The switch and arrows **replace** the history entry rather than pushing, so Back returns to where the reader came from.
- Keep D-14 (a night that is over is not a row) and the night-in-progress rule.

## 3. One Night view

- **Dark base map** in Night, in both themes (the existing night island). Dark-sky heat uses the dark heat ramp (slate → amber → pale gold); aurora keeps its greens (night-words N2).
- **Aurora | Dark sky chips** (a two-way chip at the start of the map's chip row) only on a night with aurora (`nightEvent.kind === 'AURORA'` or stored aurora results). Night opens on Aurora; the choice lasts for that night. No aurora: no chip, dark-sky map.
- **Meteors:** dark-sky map, plus one line under the chips: "Quadrantids · ~80 at peak" (`showerName` and the served `glance`; never composed).
- **Aurora line:** the existing "Aurora · Kp 5 · glow across the whole UK" moves from the Sun maps to here. Beyond tonight, add the served note that cloud isn't forecast yet (night-words: rated on an assumed half cloud): "cloud not forecast yet, rated as half cloud".
- **Header, as sunrise and sunset (N3 reversed):** title "Tonight Thu 31" / "Tomorrow night Fri 1" / "Sunday night Sun 3"; second line "Maybe · best: The Duke of Portland Boathouse, Worth it", from Part A's served `best` and the night's verdict. Confidence where served. **List works** on nights, ordered by rating then the same tie-break.
- **Not scored yet** (a night the afternoon run hasn't reached, or a failed run): header "Not scored yet · dark-sky places shown unrated"; a note "Sunday night isn't scored yet" / "Scores arrive each afternoon for the next four nights. This night isn't in yet."; dark-sky places drawn unrated; no heat, no legend; any meteor line still shows.
- **LITE:** Night shows Dark sky; on an aurora night, today's aurora Pro door takes the Aurora chip's place (`aurora-pro-door-plan.md`). No locked chip.
- Bottom bar on the phone: "Other windows" in Sun, "Other nights" in Night.

## 4. Remove from the Sun maps

- The Aurora chip and its caption ("Aurora · Kp 5 · glow across the whole UK") on sunrise and sunset maps, including on tomorrow's sunrise.
- Night kinds among a sunrise's or sunset's topic pills (NLC is the exception: it stays a day topic, owner decision "both").

## 5. This week cards

- The night row stays where it is. Routing:
  - **Aurora** → Night on its date, Aurora map.
  - **Meteors** → Night on its date, Dark sky, with the shower line. Card title: "Quadrantids · ~80 at peak"; second line "Best: Copt Hill, Worth it", or "Not scored yet".
  - **NLC** → Sun on the window it's near (as today), since it's also a day topic.
  - Sunrise, sunset and day topics: unchanged.
- **Dark-sky readers only:** a "Dark sky · Worth it" card on a night whose best place is Worth it ("Best: Blackhall Rocks, Worth it") → Night, Dark sky. Maybe and Poor nights get no card.
- Event-only readers never see a plain dark-sky card.

## 6. "What do you shoot?"

In the first-visit prompt with the home postcode (`postcodePromptDue`, `UserSettingsModal`), and in Settings:

> **What do you shoot?**
> ☑ Sunrise and sunset · Always on (checked, disabled)
> ☑ Night-sky events · Aurora, meteor showers, noctilucent cloud
> ☐ Dark-sky nights · Milky Way, star trails: any clear, moonless night
> You can change this in Settings.

- Defaults: events on, dark-sky off (Part A).
- Existing readers see it once on their next visit (`interestsAsked`); dismissing keeps the defaults.
- Real checkboxes with labels.

## 7. Delete

- The astro and aurora rows in the window sequence, and `mapEvents.js`'s four-questions-per-date logic for them.
- The kind chip in `WindowPill`.
- The Aurora chip and caption on Sun maps.
- The separate aurora map step and the light base map for astro.
- The client `Math.max` licence for night bests (Part A serves `best`), and the night exceptions in the header: no best, no confidence, List disabled.
- The card routing that sent Aurora and Meteors to a sunset.
- Their tests and docs.

## 8. Tests

- Switch: radio semantics and keys; date kept both ways; returns to the Sun window left; always opens in Sun; accessible name carries the event.
- Sequences: Sun has no nights; Night has four (dark-sky reader) or event nights only (event-only reader); hidden for neither; first/last disabled with the description; D-14 kept; history replaced not pushed.
- Night view: dark base in both themes; Aurora | Dark sky only on aurora nights, opening on Aurora; meteor line from served fields; not-scored state; LITE Pro door; header best from the served field; List enabled.
- Sun maps: no Aurora chip or caption.
- Cards: each routes as §5; dark-sky card only for dark-sky readers and only on Worth it.
- Interests: prompt beside postcode; asked once; defaults.
- e2e at 390 × 844, 1280, foldable open portrait and book (per the iPhone Duo bundle), both themes; 320 with 200% text has no horizontal overflow; keyboard-only walk through Sun → Night → arrows → Back.

## 9. User guide

- `landing/guide/map.html`: Sun and Night, the arrows in each, the Aurora | Dark sky chips, the meteor line, not scored yet.
- `landing/guide/night-sky.html`: rewrite around Night; aurora and meteors open Night; dark-sky nights are an interest you choose.
- `landing/guide/this-week.html`: where night cards go; the dark-sky card for dark-sky readers.
- `landing/guide/settings.html` and `getting-started.html`: "What do you shoot?".
- Retake every screenshot showing the old window sequence, the kind chip, the Aurora chip on a Sun map, or the light astro map, in both themes.

## 10. Landing page

Grep `landing/*.html` for map and night-sky screenshots; retake those that show the old sequence or the astro map.

## 11. Docs and changelog

- `docs/design/map-tab-v2/README.md`, `night-words-plan.md` (N3 reversed; nights now have a header and List), `aurora.md`, `map-tab.md`, `screen-spec.md`, `DECISIONS.md` ("the map has two rhythms, Sun and Night; arrows never mix them; the map opens in Sun; readers choose night-sky events and dark-sky nights separately").
- `changelog.d/<date>-sun-and-night.md`:
  > "The map now has two modes. Sun steps through sunrises and sunsets, every day, and never stops on a night. Night shows one map per night for the next four nights, named when something is on, such as aurora or a meteor shower, with the best place and a list like any sunset. Aurora and meteor cards now open the right night. Tell PhotoCast what you shoot, and Night shows only the nights you care about."

## Not in this change

- Scoring, thresholds and prompts.
- Sunrise and sunset maps beyond removing the Aurora chip.
- Ask.
