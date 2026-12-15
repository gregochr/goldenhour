# Fell — PhotoCast's new visual identity

**What this is:** a restyle, not a redesign. The structure, the flow, the heat-map cards and every
feature stay exactly where they are. What changes is colour, type and finish, plus four small
layout fixes that fell out of the review.

**Where it goes in the repo:** `docs/design/fell-restyle/` (this README, the prototype and the
screenshots). The build instructions are in `CLAUDE_CODE_PROMPT.md`.

## The idea in one line

Slate in the dark, cool grey in the light, and the only warm colour on screen is good light. A 5★
morning glows coral and amber; a 2★ one fades into the slate. Warmth means "go here".

## Files

| File | What it is |
|---|---|
| `Fell Screens.html` | Clickable reference prototype: six screens, each in dark and light |
| `Fell States.html` | Edge states and the D3–D13 rules (sections A–L) |
| `DECISIONS.md` | D1–D13, the heat ramp table and where everything over the map goes |
| `screenshots/f1-phone-this-week.png` | Phone, This week (first day at 208 px) |
| `screenshots/f2-browser-this-week.png` | Browser 1440 × 900, This week (no scrolling) |
| `screenshots/f3-browser-map.png` | Browser map with a place open (one toolbar, one legend, one go button) |
| `screenshots/f4-phone-map.png` | Phone map tab (top trimmed, map gains ~70 px) |
| `screenshots/f5-phone-further-ahead.png` | Phone Further ahead, 90 days, month bar, one row open |
| `screenshots/f6-browser-further-ahead.png` | Browser Further ahead, list + detail panel |

## Tokens

All text pairs below are measured WCAG AA (4.5:1) on bg, surface and chip; icon-only colours are ≥ 3:1.

| Token | Dark (default) | Light |
|---|---|---|
| bg | `#0E141B` | `#F2F5F8` |
| surface (cards, panels) | `#172029` | `#FFFFFF` |
| chip (controls, segmented, inputs) | `#1F2A36` | `#E5EAF0` |
| ink | `#EDF2F7` | `#132030` |
| ink-2 (secondary) | `#A9B6C5` | `#4A5A6D` |
| ink-3 (captions, credits) | `#93A1B2` | `#5A697B` |
| on / on-ink (pressed segment) | `#EDF2F7` / `#0E141B` | `#132030` / `#FFFFFF` |
| focus ring | `#8DB4FF` | `#2A64D6` |
| accent text ("Best this week") | `#F2A94B` | `#9A5208` |
| best-window ring + glow | `#F2A94B`, glow `rgba(242,169,75,.38)` | `#F2A94B`, glow `rgba(242,169,75,.35)` |
| go button fill / text | `#F2A94B` / `#1A1206` | same |
| verdict 5★ / 4★ / 3★ text | `#FFB35C` / `#F3C27A` / `#C8D1DC` | `#A14A0A` / `#94580E` / `#4A5A6D` |
| yours (bookmark) | `#C9A0E8` | `#7A4FB5` |
| tide | `#6CC3E0` | `#0B6F93` |
| meteors / night sky | `#B8A4F0` | `#5B47B0` |
| sun dates | `#F2A94B` | `#A85D00` |
| map sea / land / coast | `#0B1016` / `#1C2631` / `#3A4A5C` | `#DBE4EE` / `#B9C5D2` / `#8A9BB0` |
| heat ramp | eight stops, see `DECISIONS.md` D3 | eight stops, see D3 |
| Met Office yellow / amber chips | `#FFE923` / `#FF9900`, black text | same (official, never restyled) |

Radii: controls 12, cards 16, panels 18. Card shadow: none in dark; `0 1px 2px rgba(19,32,48,.06), 0 6px 18px rgba(19,32,48,.08)` in light.

## Type

**Figtree** for everything (400, 500, 600, 700, 800), tabular numbers for times, ratings and heights.
Headings 800 with −0.015em tracking. Sentence case everywhere. No monospace, no uppercase labels,
no serif. IBM Plex Sans, IBM Plex Mono and Newsreader are removed.

## The four refinements (agreed with Chris, 15 Dec)

1. **3★ is muted.** Amber and coral are reserved for 4★ and 5★; 3★ is a dusty khaki-grey.
2. **Phone map top trimmed.** Blue/golden hour and From Home move into the stepper's pull-down; the
   Met Office credit stays under the warning row (D10). The map gains about 50 px.
3. **Warnings are a chip, not a bar.** The official yellow/amber is kept, but only as a small chip
   ("Yellow") followed by plain text ("Warning of rain"), so it stops out-shouting the heat map.
4. **Light-mode heat has contrast.** Darker land and stronger slate for poor ratings, so 2★ reads
   as "no" in light mode too.

## Also in these screens

- **Map place panel** ends in one primary action, **Leave by HH:MM**, which opens directions
  (sub-line: drive time and what you arrive for). "Show in This week" is the quiet secondary.
  "Zoom to it" is gone. One toolbar (Regions, List, Filters), one legend, zoom.
- **Further ahead covers 90 days** (today to roughly mid-March). Phone: a pinned month bar
  (Dec 3 · Jan 4 …) jumps to a month; rows still expand in place. Browser: a compact list on the
  left with the same month bar, and the selected date's detail in a panel on the right. Each kind
  of date has its own icon and colour (sun, meteors, moon for dark skies, tide) instead of a
  coloured left edge; facts are a short labelled list, not a dotted run.

- **Today's light stays in the header**: the browser shows "Today" with blue and golden times for
  morning and evening; the phone shows the two golden times stacked beside the wordmark, without
  adding height.

## Placeholders in the mocks

Leave-by time and drive time, cloud percentages, warning times, Thu–Sat event times, and all
Further ahead dates and tide heights are illustrative. The app's real data drives all of these.
