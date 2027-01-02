# The four-model blend for sunrises that look out over the North Sea

**Status:** plan, 2027-01-01, reviewed once; corrected 2027-01-02 after the live check (§2). Asked for by the owner: sunrises matter as much as sunsets.

## 1. The gap

The live request takes the blend's Met Office member from `best_match`, and Open-Meteo switches that to another model over the North Sea. The code knew one edge, 1.6°E at every latitude. **The real edge is further west in the north:** from
54.9°N `best_match` is Norway's MET Nordic model wherever its grid reaches (read in Open-Meteo's public code, and seen live).

| Latitude | `best_match` stops being the Met Office at |
|---|---|
| below 54.9°N | 1.8°E (2.19°E for the Dutch model below 53.79°N); the code uses 1.6 |
| 55.0 | 0.94°E |
| 55.5 | 0.74°E |
| 56.0 | 0.54°E |
| 57.0 | 0.12°E |

Counted on the 264 enabled places plus two since disabled, sunrise geometry, every seventh day of a year (13,992 sunrises, no sunset affected):

| | Share of sunrises |
|---|---|
| Blend right today | 58% |
| No blend today, far point (226 km) in the gap | 24% |
| **Blend today, but its far figure used the wrong model** | 17% |
| A horizon point (113 km) in the gap | 1% |

By region, sunrises with the far point in the gap: North York Moors & Coast 87%, Northumberland & Tyneside 64%, Yorkshire Dales 20%, Lake District none.

**The 17% made no wrong decision.** In none of them is a horizon point in the gap, and the decision to let a slot back in reads only those. The far figure sets the thin-strip wording Claude sees. On 1 January no place is in the 17%; the
first are in early February.

## 2. What the live check showed (gate N0, 2 January 2027, 00:20 UTC)

- A five-model request for 20 North Sea points was accepted, with every model present for the first 48 hours.
- `ukmo_seamless` (Open-Meteo's join of the Met Office 2 km and 10 km models) equals `best_match` at five points inside the Met Office area, for all 96 hours and all three cloud layers. At three points in the gap it has every hour and
  `best_match` is something else.

So `ukmo_seamless` is today's Met Office member under its own name, for all four days. It replaces `ukmo_uk_deterministic_2km`, which the first version used and which stops at about 48 hours.

## 3. The build (the far point only)

**Why no new test is needed.** The decision is made on the cone, and in these slots the cone is where the tables were tested. The test at our own places took the Met Office model by name at every point, the eastern far points included.
So this is the tested arrangement. January's verdict covers it as it covers the rest.

1. Today's number stays `best_match` everywhere, byte for byte.
2. **The mask follows the real edge:** besides the old rules, `hasBlend` is false from 54.9°N where longitude is at or beyond 0.95 − 0.42 × (latitude − 54.9). That lies 0.02 to 0.05° west of the edge from 54.9 to 58°N.
3. **Eastern area:** that strip, and 1.6°E and beyond, at 51°N and north. A chunk holding an eastern point also asks for `ukmo_seamless`, which is the Met Office member there. Cells are ordered west first, so at most one chunk mixes. Every other chunk sends exactly
   today's request.
4. If a five-model chunk is refused or unreadable, it and later eastern chunks are asked as four models, and eastern points have no blend. The land blend is never lost to an eastern failure.
5. The far point may be in the eastern area on any day the blend covers. The cone and the upwind point keep the mask, so a horizon point in the gap still means no blend.
6. The Model Config settings already in place switch it. No new setting, column or prompt wording.

**Cost:** 1.5 calls a point instead of 1.2, for eastern points only.

## 4. A horizon point in the gap (left masked)

1% of sunrises, all in the North York Moors & Coast. There "today's number" is itself another model at part of the cone, so the tables are not shown to hold. It would need a test against the North Sea platforms in NOAA's archive (EHJA, EHAK, EHFD, EHPG,
ENLE, ENWV: 77 to 81 usable sunrises each, 6 October to 28 December; EHDV has 35). Worth doing if places are added that look further east.

## 5. Looked at and not chosen

- **Three forecasts, without the Met Office:** not needed, all four reach.
- **Today's far value beside a blended cone:** on 1,798 land rescues it changed the thin-strip reading in 7% and moved the far figure by over 20 points in 36%.
- **`ukmo_seamless` everywhere:** the same answer on land, at 1.5 calls a point for every point.
- **Six forecasts:** `low-cloud-more-models-plan.md` decides that for everywhere; its proof on fresh days comes in mid-February at the earliest.

## 6. Checks after release

Near-term rows for North York Moors & Coast sunrises carry a blend, where today most carry none. No rise in fallback warnings. The day's call total stays under 9,500. If Open-Meteo moves the edge again, the two models stop matching on land: repeat §2's comparison when a fallback or a jump in
disagreement is seen.
