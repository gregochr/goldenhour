# The four-model blend for sunrises that look out over the North Sea

**Status:** plan, 2027-01-01, reviewed once. Asked for by the owner: sunrises matter as much as sunsets, and today a quarter of ours get no second opinion.

## 1. The gap

`LowCloudBlend.hasBlend` is false from 1.6°E, because the live request takes its Met Office member from `best_match`, and Open-Meteo switches that to another model out there.
One masked point (three horizon points at 113 km, one far point at 226 km) leaves the whole slot on today's number.

Counted on the 264 enabled places plus two since disabled, sunrise geometry, every seventh day of a year: 25% of sunrises are masked, and no sunset.

| Region | Places | 1 January | 20 March | Over the year |
|---|---|---|---|---|
| North York Moors & Coast | 35 | 23 | 35 | 90% |
| Northumberland & Tyneside | 100 | 0 | 74 | 31% |
| Yorkshire Dales | 62 | 0 | 12 | 6% |
| Lake District | 67 | 0 | 0 | 0% |

**In 98% of them (3,421 of 3,493) only the far point is masked.** The other 72 have a horizon point in the mask, all in the North York Moors.

## 2. What exists out there

Open-Meteo's open archive, runs of 30 December, eight points from 53.3 to 56.4°N and 1.0 to 3.4°E: the Met Office 2 km model, ARPEGE, ECMWF, DMI HARMONIE and AIFS all have every hour.
So the same four forecasts are there. Only the way we ask for the Met Office one fails.

## 3. Track F: the far point only (build now)

Ask for `ukmo_uk_deterministic_2km` by name at the eastern points, and let the far point use it.

**Why no new test is needed.** The decision to let a slot back in is made on the cone alone, and in these slots the cone is where the tables were tested. The far figure is then read beside it, and the
test at our own places took the Met Office model by name at every point, the eastern far points included. So this is the tested arrangement, not a new one. January's verdict covers it as it covers the rest.

**Rules:**

1. Today's number stays `best_match` everywhere, byte for byte.
2. The five-model request is used only for a chunk holding an eastern point (1.6°E and beyond, 51°N and north). Cells are ordered west first, so at most one chunk mixes. Every other chunk sends exactly today's request.
3. If a five-model chunk is refused or unreadable, it and later eastern chunks are asked as four models. The land blend is never lost to an eastern failure. If the named model has no value, that point has no blend.
4. The far point may be in the east for today and tomorrow only. Two and three days ahead keep the old mask: their Met Office member is another model with its own tables. An eastern point is blended only for the first 48 hours of its series (from 00:00 UTC today), so a western point sharing its 0.1 degree cell gets nothing on later days.
5. The cone and the upwind point keep the old mask.
6. The Model Config checkbox already in place switches it, with the rest of the blend. No new setting, column or prompt wording.

**Cost:** 1.5 calls a point instead of 1.2, for eastern points only.

**Gate before merging (N0):** a live request shows that `ukmo_uk_deterministic_2km` answers at North Sea points with hours to at least 48, and that the five-model form is accepted.

## 4. Track C: a horizon point in the gap (left masked)

About 0.5% of all sunrises. There "today's number" itself is another model at part of the cone, so the tables are not shown to hold. It would need a test against the North Sea platforms in NOAA's archive
(EHJA, EHAK, EHFD, EHPG, ENLE, ENWV: 77 to 81 usable sunrises each, 6 October to 28 December; EHDV has 35). Not worth doing now. It becomes worth doing if places are added that look further east.

## 5. Looked at and not chosen

- **Three forecasts, without the Met Office:** not needed, all four reach.
- **Today's far value beside a blended cone:** on 1,798 land rescues it changed the thin-strip reading in 7% and moved the far figure by over 20 points in 36%.
- **Six forecasts:** `low-cloud-more-models-plan.md` decides that for everywhere; its proof on fresh days comes in mid-February at the earliest.

## 6. Checks after release

Near-term rows for North York Moors & Coast sunrises carry a blend, where today most carry none. No rise in fallback warnings. The day's call total stays under 9,500.
