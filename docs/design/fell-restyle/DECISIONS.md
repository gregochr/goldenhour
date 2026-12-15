# Fell restyle: decisions D1–D13 (15 Dec 2026)

These override anything in `CLAUDE_CODE_PROMPT.md` or `README.md` that disagrees. The drawings
for every state below are in `Fell States.html` (sections A–L) and `screenshots/s-*.png`; the six
main screens are in `Fell Screens.html` (`screenshots/f*.png`).

| # | Decision |
|---|---|
| D1 | Keep Fell as it is. No place photos, no light-driven colour band, no second display typeface. |
| D2 | Accept the replacement light-mode colours (README token table). |
| D3 | Heat ramp: the table below. **5★ is the brightest stop in dark**, so the bloom stays (dark only). |
| D4 | Delete the verdict colour scale: `STOPS_VERDICT`, the mode switch, its setting, its tests. |
| D5 | Appearance (Follow system / Dark / Light) is stored per device. No database change. |
| D6 | Bloom off in light mode. |
| D7 | Everything that floats over the map gets a home: table below, drawn in `Fell States.html` §F. |
| D8 | Keep today's Leave by rule (sunrise or sunset, minus drive, minus 20 min). Sub-line uses the existing wording: "1 h 48 drive, arrive 08:01, 20 min before sunrise". |
| D9 | Header: labelled **Sunrise** and **Sunset** (the served values) with "blue from / blue until" beside them on desktop. States: home, away (always labelled "Today at Keswick" / "At Keswick"), no postcode ("Set a postcode"). On phone, tapping the times opens the popover in §B. |
| D10 | The Met Office credit stays under the warning row (licence link, stale line and "?" with it). The phone map gains ~50 px, not 70. |
| D11 | Keep "Zoom to it" on past windows only, where it is the panel's only action (§G). |
| D12 | Further ahead: keep the served fact rows (one per line, no invented labels); all seven families get an icon (coastal, aurora, air, night-sky, sun-moon, dust, eclipse); open the first watched row, else the first row; the phone month bar is 46 px and pins under the 69 px top bar. |
| D13 | The extra states are drawn in `Fell States.html`. Phone lens fixed: Drive and Rating are two menu buttons ("Drive 1h30 ⌄", "Rating Any ⌄") so both fit at 390 px and 320 px; Your places fades at its right edge to show it scrolls. Desktop keeps the segmented controls. |

## D3 — heat ramp stops

Every stop takes black or white text at ≥ 4.5:1 (column "text"). Dark luminance rises steadily
from 1★ to 5★ (5★ brightest, so the bloom adds light where the light is best). Light luminance
falls steadily from 1★ to 5★ (poor fades into the pale map, good is the deepest colour). Nothing
at or below 3★ is warm: 3★ is a neutral grey (hue saturation 3–5 %).

| Score | Dark hex | L | Text | Light hex | L | Text |
|---|---|---|---|---|---|---|
| 1 | `#2B3A4B` | 0.040 | white 11.6 | `#E4E9EF` | 0.810 | black 17.2 |
| 2.2 | `#34495F` | 0.063 | white 9.3 | `#D0D8E1` | 0.680 | black 14.6 |
| 2.8 | `#4F6177` | 0.115 | white 6.4 | `#B8C2CC` | 0.531 | black 11.6 |
| 3 | `#6F7276` | 0.167 | white 4.8 | `#A7A69E` | 0.380 | black 8.6 |
| 3.2 | `#8A8472` | 0.231 | black 5.6 | `#A39A84` | 0.326 | black 7.5 |
| 3.9 | `#D98A3A` | 0.332 | black 7.7 | `#D9772A` | 0.281 | black 6.6 |
| 4.3 | `#F0A656` | 0.465 | black 10.3 | `#BD501B` | 0.166 | white 4.9 |
| 5 | `#FFC98E` | 0.650 | black 14.0 | `#A33A17` | 0.109 | white 6.6 |

The old rule "brightest at the hot end" now holds in dark; in light it inverts, and since the
bloom is off in light (D6), nothing relies on it there. Update the ramp tests to assert: dark L
strictly increasing; light L strictly decreasing; every stop has a 4.5:1 text colour; stops ≤ 3
have HSL saturation ≤ 0.15 or hue outside 15–60°.

## D7 — where each floating thing goes

| Floats over the map today | Goes to |
|---|---|
| Best bet · why | Place panel: the best bet opens selected; its reason sits under "Why it's the best bet" |
| Hot-topic chips | Stepper pull-down, "Also this window" |
| Big-seas line | Stepper pull-down, one of the "Also this window" chips |
| Find rows | The Find field's own results list in the header |
| Colour key | The legend bar (bottom left); tapping it opens the legend popover |
| "Not scored yet" line | Legend popover, as a key row |
| Legend panel (stand-down hatch, outside/yours keys, reach-rings toggle, confidence note) | Legend popover |
| Counts footer | Legend popover footer |
| Lens note | Toolbar: the Filters badge shows how many are on; the popover lists them |
| Desktop tide strip | Toolbar: a Tide button (matches the phone dock) |
| Desktop Ask field | Header, beside Find |
| Origin chip | Desktop title line "From Home ⌄"; phone stepper pull-down |
| Scored toast | Transient toast, bottom centre, as today |
| Lite viewline upsell | Place panel, above the actions (Lite only) |
| 4-day topic strip | **Cut — needs Chris's OK.** This week already shows the next four days, and the stepper moves through them. |

Toolbar is top-left of the map (Regions, List, Tide, Filters); the legend bar is bottom-left with
its popover above it; zoom is bottom-right.

## Day names (one formatter everywhere)

`Yesterday` (past windows only), `Today`, `Tomorrow`, each followed by the date in a quieter
weight ("Tomorrow  Wed 16"); after that, short weekday and date ("Thu 17"). Events read
"Tomorrow sunrise", "Thu 17 sunset". Screen readers get "Tomorrow, Wed 16". Never the full
weekday ("Wednesday"). Applies to day headers, the best line, Your places chips, the map title
and stepper, and Find results (table in §A).

## Other states drawn

Quiet folded day ("Fri 18  Nothing above 2★  2 topics ⌄"); a passed sunrise cell ("Sunrise
08:22, Gone"); the empty Your places hint; not-rated and stood-down cards (hatched map); Lite Pro
pills (filled, sentence case), the upsell sheet and Lite's Ask dock; the phone place sheet with
Leave by; the stepper pull-down; a past-window panel; Ask open (desktop 440 px dock, phone full
screen); the ☰ menu; a Settings dialog with Appearance; an Operations panel with a chart; 320 px
phone; 768 px tablet (browser header with Find, two day columns); focus rings on dark and light
(dark `#8DB4FF` ≥ 7:1, light `#2A64D6` ≥ 4.4:1 on bg, surface and chip).

All data in the drawings is illustrative.
