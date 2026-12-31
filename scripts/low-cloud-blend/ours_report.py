"""Part B report: match check first, then what the blend would change at our own places.

Reads cache/ours/ (private) and writes data-ours/report.md and stats.json (totals and twenty flips only).
The per-slot table of reader-rated slots goes to cache/ours/rated.md, which git ignores.
"""
from __future__ import annotations

import collections
import csv
import json
import os
import sys
from datetime import date

import numpy as np

import blend_score as bs
import common
import cone_common as cc
import cone_observe
import cone_score
import ours_extract as oe

DATA_OURS = os.path.join(common.HERE, "data-ours")
CHOICE = os.path.join(cc.DATA_CONE, "choice.json")  # the frozen tables; nothing is refitted
BLOCKED = cone_score.BLOCKED
MATCH_FLOOR = 0.75
FLAG_SHIFT = 0.10
TWENTY = 20
BANDS = ["afternoon", "overnight", "evening"]
OTHER_STOPS = ("LOW_VISIBILITY", "PRECIPITATION")
VARIANTS = [(m, h) for m in oe.MARGINS for h in (True, False)]


def variant_name(v):
    return f"margin {v[0]} min, {'with' if v[1] else 'without'} hourly runs"


def cone_and_far(points):
    """Raw values [row, 4 points] to (cone, far) whole numbers, NaN where a value is missing."""
    whole = cc.round_half_up(np.nan_to_num(points))
    cone = cc.cone_of(*whole[:, :3].T).astype(float)
    cone[np.isnan(points[:, :3]).any(axis=1)] = np.nan
    far = whole[:, 3].astype(float)
    far[np.isnan(points[:, 3])] = np.nan
    return cone, far


def blended(values, table_cone, table_far):
    """Raw values [row, 4 points, 4 models] to the translated blend's (cone, far)."""
    whole = cc.round_half_up(np.nan_to_num(values))
    point = cc.blend_point(whole)
    gone = np.isnan(values).any(axis=2)
    cone = np.asarray(table_cone, float)[cc.cone_of(*point[:, :3].T)]
    cone[gone[:, :3].any(axis=1)] = np.nan
    far = np.asarray(table_far, float)[point[:, 3]]
    far[gone[:, 3]] = np.nan
    return cone, far


# ---------------------------------------------------------------- match check


def match(replayed, stored):
    both = ~np.isnan(replayed) & ~np.isnan(stored)
    n = int(both.sum())
    if not n:
        return {"n": 0}
    a, b = replayed[both], stored[both]
    d = np.abs(a - b)
    return {"n": n, "within_5": float((d <= 5).mean()), "within_10": float((d <= 10).mean()),
            "within_20": float((d <= 20).mean()), "mean_abs": float(d.mean()),
            "over_60_agree": float(((a > BLOCKED) == (b > BLOCKED)).mean())}


def match_check(replays, rows):
    """{variant: {"near"/"far": {"all" or "band lead": figures}}}."""
    stored = {"near": column(rows, "near"), "far": column(rows, "far")}
    groups = {"all": np.ones(len(rows), bool)}
    for b in BANDS:
        for lead in ("0", "1"):
            groups[f"{b}, lead {lead}"] = np.array([r["band"] == b and r["lead"] == lead for r in rows])
    out = {}
    for variant, (near, far) in replays.items():
        out[variant_name(variant)] = {
            side: {g: match(value[m], stored[side][m]) for g, m in groups.items() if m.any()}
            for side, value in (("near", near), ("far", far))}
    return out


def best_variant(checks):
    return max(VARIANTS, key=lambda v: checks[variant_name(v)]["near"]["all"].get("within_20", 0.0))


def column(rows, key):
    return np.array([np.nan if r[key] is None else r[key] for r in rows], float)


# ---------------------------------------------------------------- flips


def flips(now, new, mask):
    """Counts for the units in ``mask``: now and blend stand-down, and the two ways of flipping."""
    a, b = now[mask] > BLOCKED, new[mask] > BLOCKED
    n = int(mask.sum())
    out = {"units": n, "now_down": int(a.sum()), "blend_down": int(b.sum()),
           "newly_down": int((b & ~a).sum()), "newly_through": int((a & ~b).sum())}
    if n:
        out["shift"] = (out["blend_down"] - out["now_down"]) / n
    return out


def exempt_flips(now, now_far, new, new_far, mask):
    mask = mask & ~np.isnan(now_far) & ~np.isnan(new_far)
    a = cone_score.with_exemption(now[mask], now_far[mask])
    b = cone_score.with_exemption(new[mask], new_far[mask])
    return {"units": int(mask.sum()), "now_down": int(a.sum()), "blend_down": int(b.sum()),
            "newly_down": int((b & ~a).sum()), "newly_through": int((a & ~b).sum())}


def flip_tables(rows, now, now_far, new, new_far):
    valid = ~np.isnan(now) & ~np.isnan(new)
    labels = {"look": (BANDS, "band"), "event": (cc.EVENTS, "event"),
              "region": (sorted({r["region"] for r in rows}), "region")}
    out = {}
    groups = [("all", np.ones(len(rows), bool))]
    for _title, (keys, field) in labels.items():
        groups += [(k, np.array([r[field] == k for r in rows])) for k in keys]
    for name, mask in groups:
        mask = mask & valid
        out[name] = {"plain": flips(now, new, mask), "exempt": exempt_flips(now, now_far, new, new_far, mask)}
    return out


def day_context(rows, now, new, index):
    """How many distinct days the flips come from."""
    days = {"newly_down": collections.Counter(), "newly_through": collections.Counter()}
    for i in index:
        a, b = now[i] > BLOCKED, new[i] > BLOCKED
        if a != b:
            days["newly_down" if b else "newly_through"][rows[i]["date"]] += 1
    both = days["newly_down"] + days["newly_through"]
    total = sum(both.values())
    return {"days_in_data": len({rows[i]["date"] for i in index}), "days_with_a_flip": len(both),
            "days_newly_down": len(days["newly_down"]), "days_newly_through": len(days["newly_through"]),
            "share_from_10_busiest_days": sum(n for _, n in both.most_common(10)) / total if total else 0.0}


def flipped(now, new, index):
    """(slot row indexes newly stood down, newly let through)."""
    down = [i for i in index if new[i] > BLOCKED >= now[i]]
    through = [i for i in index if now[i] > BLOCKED >= new[i]]
    return down, through


def reasons(rows, through):
    counts = collections.Counter(rows[i]["reason"] or "none" for i in through)
    return {"let_through": len(through), "by_stored_reason": dict(sorted(counts.items())),
            "still_stopped": sum(counts[k] for k in OTHER_STOPS)}


def rating_cost(rows, now, new, index):
    """Stars at stake, and the change in slots left to rate under today's 60% rule (rain and visibility
    stops stay stopped, whichever number is used)."""
    down, through = flipped(now, new, index)
    days = len({rows[i]["date"] for i in index}) or 1
    stars = collections.Counter(rows[i]["rating"] for i in down if rows[i]["rating"] is not None)
    added = [i for i in through if rows[i]["reason"] not in OTHER_STOPS]
    lost = sum(rows[i]["reason"] not in OTHER_STOPS for i in down)
    return {"days": days, "newly_down": len(down), "newly_down_with_stars": sum(stars.values()),
            "stars": {str(k): stars[k] for k in sorted(stars)},
            "newly_through": len(through), "through_not_stopped_otherwise": len(added),
            "through_without_stored_rating": sum(rows[i]["rating"] is None for i in added),
            "extra_ratings_per_day": len(added) / days, "lost_ratings_per_day": lost / days,
            "net_ratings_per_day": (len(added) - lost) / days,
            "open_now_per_day": sum(not now[i] > BLOCKED and rows[i]["reason"] not in OTHER_STOPS
                                    for i in index) / days}


def flip_source(rows, now, new, met, index):
    """Of the flips against the stored value, how many the replayed Met Office already disagrees with."""
    down, through = flipped(now, new, index)
    both = [i for i in down + through if not np.isnan(met[i])]
    replay = sum(bool(met[i] > BLOCKED) == bool(new[i] > BLOCKED) for i in both)
    return {"flips": len(both), "replay_already_differs": int(replay), "other_models": len(both) - int(replay)}


# ---------------------------------------------------------------- who was right


def truths(rows, index, stations):
    """{row index: (station id, low cloud seen)} at production's hour, as in cone_observe."""
    judged, out = {}, {}
    for i in index:
        if stations[i] is None:
            continue
        sid = stations[i][0]
        if sid not in judged:
            file = oe.path("obs", f"GHCNh_{sid}_2026.psv")
            judged[sid] = cone_observe.judged_reports(file) if os.path.exists(file) else []
        view = {"station": sid, "date": rows[i]["date"], "event": rows[i]["event"],
                "event_hour": common.iso(rows[i]["hour"])}
        row = cone_observe.row_for(view, judged[sid])
        if row[4] == "ok":
            out[i] = (sid, row[7] == 1)
    return out


def right(rows, index, truth, now, new):
    """Blend and stored calls against the airport over ``index``."""
    out = {}
    for name, keep in [("all", index)] + [(e, [i for i in index if rows[i]["event"] == e]) for e in cc.EVENTS]:
        seen = np.array([truth[i][1] for i in keep], bool)
        out[name] = {"units": len(keep), "blocked": int(seen.sum()),
                     "blend_right": int(((new[keep] > BLOCKED) == seen).sum()) if keep else 0,
                     "now_right": int(((now[keep] > BLOCKED) == seen).sum()) if keep else 0}
    return out


def interval(rows, covered, truth, now, new):
    """Wrong calls of blend and "now", with blend_score's lower bound (days resampled); None under 30 days."""
    names, day_index = np.unique([rows[i]["date"] for i in covered], return_inverse=True)
    if len(names) < cone_score.MIN_TEST_DAYS:
        return None
    seen = np.array([truth[i][1] for i in covered], bool)
    return bs.compare(seen, new[covered] > BLOCKED, now[covered] > BLOCKED, day_index,
                      bs.day_weights(len(names)))


def who_was_right(rows, index, stations, now, new, met):
    truth = truths(rows, index, stations)
    covered = [i for i in index if i in truth]
    flips_ = [i for i in covered if (now[i] > BLOCKED) != (new[i] > BLOCKED)]
    out = {"slots_within_25km": sum(stations[i] is not None for i in index), "covered_slots": len(covered),
           "places": len({rows[i]["location"] for i in covered}),
           "stations": len({truth[i][0] for i in covered}), "days": len({rows[i]["date"] for i in covered}),
           "covered": right(rows, covered, truth, now, new), "flips": right(rows, flips_, truth, now, new),
           "flip_days": len({rows[i]["date"] for i in flips_})}
    out["interval"] = interval(rows, covered, truth, now, new)
    same = [i for i in covered if not np.isnan(met[i])]
    moved = [i for i in same if (met[i] > BLOCKED) != (new[i] > BLOCKED)]
    out["replayed"] = {"covered": right(rows, same, truth, met, new), "flips": right(rows, moved, truth, met, new),
                       "interval": interval(rows, same, truth, met, new)}
    return out


# ---------------------------------------------------------------- twenty flips and ratings


def twenty(rows, now, new, index):
    """The largest changes among flipped slots, at most one per date, event and region."""
    down, through = flipped(now, new, index)
    ranked = sorted(down + through,
                    key=lambda i: (-abs(new[i] - now[i]), rows[i]["date"], rows[i]["event"], rows[i]["name"]))
    seen, out = set(), []
    for i in ranked:
        r = rows[i]
        key = (r["date"], r["event"], r["region"])
        if key in seen:
            continue
        seen.add(key)
        if r["rating"] is not None:
            stored = f"{r['rating']} stars"
        else:
            stored = r["reason"] or "no stars, no reason"
        out.append({"name": r["name"], "date": r["date"], "event": r["event"], "look": r["band"],
                    "now": int(now[i]), "blend": int(new[i]),
                    "outcome": "stood down" if new[i] > BLOCKED else "let through", "stored": stored})
        if len(out) == TWENTY:
            break
    return sorted(out, key=lambda f: (f["date"], f["event"], f["name"]))


def read_ratings():
    with open(oe.path("ratings.csv"), newline="") as fh:
        return list(csv.DictReader(fh))


def rated_slots(rows, last, ratings, now, new):
    """(totals for the report, private per-slot lines)."""
    totals = {k: {"slots": 0, "down_now": 0, "down_blend": 0, "newly_down": 0, "newly_through": 0}
              for k in ("rated 3 or more", "rated 2 or less")}
    lines, unmatched = [], 0
    for r in ratings:
        i = last.get((r["location_id"], r["event_date"], r["event_type"].lower()))
        if i is None or np.isnan(now[i]) or np.isnan(new[i]):
            unmatched += 1
            continue
        a, b = bool(now[i] > BLOCKED), bool(new[i] > BLOCKED)
        t = totals["rated 3 or more" if int(r["rating"]) >= 3 else "rated 2 or less"]
        for key, hit in (("slots", True), ("down_now", a), ("down_blend", b), ("newly_down", b and not a),
                         ("newly_through", a and not b)):
            t[key] += int(hit)
        lines.append([rows[i]["name"], r["event_date"], r["event_type"].lower(), r["rating"], r["seen"],
                      r["forecast_rating"], int(now[i]), int(new[i]), "yes" if a else "no", "yes" if b else "no"])
    return {"ratings": len(ratings), "without_a_slot": unmatched, "by_reader_rating": totals}, lines


def private_table(lines):
    head = ["name", "date", "event", "reader rating", "colour/flat", "star shown", "stored now %",
            "replayed blend %", "stood down now?", "would be?"]
    return table(head, sorted(lines, key=lambda x: (x[1], x[2], x[0])))


# ---------------------------------------------------------------- the report


def pct(x):
    return f"{100 * x:.1f}%"


def table(head, body):
    out = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    return "\n".join(out + ["| " + " | ".join(str(c) for c in row) + " |" for row in body]) + "\n"


def match_cells(m):
    if not m.get("n"):
        return ["0", "", "", "", "", ""]
    return [m["n"], pct(m["within_5"]), pct(m["within_10"]), pct(m["within_20"]), f"{m['mean_abs']:.1f}",
            pct(m["over_60_agree"])]


def match_lines(checks, chosen):
    head = ["n", "within 5", "within 10", "within 20", "mean abs diff", "same side of 60"]
    name = variant_name(chosen)
    out = ["## 1. Match check: is the replay really us?", "",
           "Replayed Met Office value against the value production stored.", ""]
    for side, title in (("near", "Cone (113 km)"), ("far", "Far point (226 km)")):
        out += [f"### {title}: every variant, all rows", "",
                table(["variant"] + head, [[v] + match_cells(c[side]["all"]) for v, c in checks.items()]),
                f"### {title}: by run hour and lead, chosen variant", "",
                table(["group"] + head, [[g] + match_cells(m) for g, m in checks[name][side].items()])]
    out += ["### Within 20 points by run hour and lead, every variant (cone)", ""]
    keys = [g for g in checks[name]["near"] if g != "all"]
    out.append(table(["variant"] + keys, [[v] + [pct(c["near"][g].get("within_20", 0)) for g in keys]
                                          for v, c in checks.items()]))
    best = checks[name]["near"]["all"]["within_20"]
    out.append(f"Chosen: **{name}**, the best overall share within 20 points ({pct(best)}; floor "
               f"{pct(MATCH_FLOOR)}). The choice sees no airport report and no rating."
               + (" It is the smallest margin tried.\n" if chosen[0] == min(oe.MARGINS) else "\n"))
    return out


def flip_row(name, c, flag=False):
    n = c["units"] or 1
    return [name + (" **(moves over 10 points)**" if flag else ""), c["units"], pct(c["now_down"] / n),
            pct(c["blend_down"] / n), f"{c['newly_down']} ({pct(c['newly_down'] / n)})",
            f"{c['newly_through']} ({pct(c['newly_through'] / n)})"]


def flip_lines(title, tables, regions):
    head = ["group", "units", "stood down now", "blend", "newly stood down", "newly let through"]
    plain = [flip_row(k, v["plain"], k in regions and abs(v["plain"].get("shift", 0)) > FLAG_SHIFT)
             for k, v in tables.items()]
    exempt = [flip_row(k, v["exempt"]) for k, v in tables.items()]
    return [f"### {title}", "", table(head, plain), f"### {title}, thin-strip exemption on both sides", "",
            table(head, exempt)]


def right_row(name, c):
    n = c["units"]
    if not n:
        return [name, 0, "", "", ""]
    return [name, n, pct(c["blocked"] / n), f"{c['blend_right']} ({pct(c['blend_right'] / n)})",
            f"{c['now_right']} ({pct(c['now_right'] / n)})"]


def interval_lines(name, i):
    if not i:
        return ["Fewer than 30 days: no interval.", ""]
    return [f"Wrong calls, blend {i['wrong']} against {name} {i['baseline_wrong']}: {pct(i['reduction'])} fewer "
            f"(one-sided 95% lower bound {pct(i['lower'])}; days resampled in blocks of {bs.BLOCK_DAYS}).", ""]


def render(s):
    out = ["# The blend at our own places: Part B result", "",
           f"{s['rows']} stored runs, {s['slots']} slots (place, date, sunrise or sunset), {s['places']} places, "
           f"{s['first_date']} to {s['last_date']} ({s['dates']} dates have stored runs, out of "
           f"{s['span_days']}). Describes; it cannot decide.", "",
           "Points come from each place's own exact coordinates. Production shares one reading per 0.1 degree "
           "cell, at the first coordinate seen, and that order is not stored.", ""]
    out += match_lines(s["match"], tuple(s["chosen"]))
    if not s["passed"]:
        out += ["## Stopped", "", "Below the floor, so no flip is reported.", ""]
        return "\n".join(out)
    regions = s["regions"]
    out += ["## 2. How many decisions flip (6a)", "",
            "Both sides are judged at over 60. \"Now\" is the stored value. A slot is its last stored run.",
            f"Rows left out (no stored or replayed value): {s['rows_left_out']}.", ""]
    out += flip_lines("Per slot", s["per_slot"], regions) + flip_lines("Per stored run", s["per_row"], regions)
    d = s["days"]
    out += [f"Places sit close together, so count days: flips come from {d['days_with_a_flip']} of "
            f"{d['days_in_data']} days (newly stood down on {d['days_newly_down']}, let through on "
            f"{d['days_newly_through']}); the 10 busiest days hold {pct(d['share_from_10_busiest_days'])} of them.",
            "", "Check, with the replayed Met Office as \"now\" (per slot, then per run):", "",
            table(["unit", "units", "stood down now", "blend", "newly stood down", "newly let through"],
                  [flip_row("slot", s["replayed_now"]["slot"]), flip_row("run", s["replayed_now"]["row"])])]
    r = s["reasons"]
    out += ["## 3. Would the let-through ones really change? (6b)", "",
            f"Of {r['let_through']} slots let through, {r['still_stopped']} were stored as stopped by low "
            "visibility or rain, so would not have changed. By stored reason: "
            + ", ".join(f"{k} {v}" for k, v in r["by_stored_reason"].items()) + ".",
            "Only the first reason is stored, so a row stored as HIGH_CLOUD may hide rain or poor visibility. "
            "\"none\" includes rows kept under the old 80% line (until 16 November).", ""]
    c = s["cost"]
    f, t20 = s["source"]["all"], s["source"]["twenty"]
    share = pct(f["replay_already_differs"] / max(f["flips"], 1))
    out += ["**How much of this is the blend, and how much the replay?** A flip against the stored value can "
            "come from the replayed Met Office already disagreeing with it. That is so for "
            f"{f['replay_already_differs']} of {f['flips']} slot flips ({share}); the other "
            f"{f['other_models']} need the other models. Among the twenty below it is "
            f"{t20['replay_already_differs']} of {t20['flips']}: picking the largest changes also picks the "
            "places where the replay is furthest from what was stored.", ""]
    out += ["## 4. Stars at stake and rating load (6c)", "",
            f"Newly stood down: {c['newly_down']} slots, {c['newly_down_with_stars']} with a stored star "
            "rating. Stars: " + (", ".join(f"{k} stars {v}" for k, v in c["stars"].items()) or "none") + ".",
            f"Newly let through: {c['newly_through']} slots; {c['through_not_stopped_otherwise']} not stopped "
            f"by rain or visibility ({c['through_without_stored_rating']} of them have no stored rating).",
            f"Slots to rate per day under today's 60% rule, over {c['days']} days: {c['open_now_per_day']:.1f} "
            f"now; plus {c['extra_ratings_per_day']:.1f}, minus {c['lost_ratings_per_day']:.1f}, net "
            f"{c['net_ratings_per_day']:+.1f}.", ""]
    w = s["right"]
    head = ["group", "units", "blocked", "blend right", "now right"]
    out += ["## 5. Who was right, near an airport (6d)", "",
            f"Middle horizon point within 25 km of a station: {w['slots_within_25km']} slots; with a usable "
            f"report: {w['covered_slots']} ({w['places']} places, {w['stations']} stations, {w['days']} days; "
            f"flips on {w['flip_days']} days). These days overlap the earlier test.", "",
            "All covered slots:", "", table(head, [right_row(k, v) for k, v in w["covered"].items()]),
            "Flipped slots only:", "", table(head, [right_row(k, v) for k, v in w["flips"].items()])]
    out += interval_lines("now", w["interval"])
    r = w["replayed"]
    out += ["The same airports with the replayed Met Office as \"now\", which takes the replay gap out:", "",
            table(head, [right_row(f"covered, {k}", v) for k, v in r["covered"].items()]
                  + [right_row(f"flipped, {k}", v) for k, v in r["flips"].items()])]
    out += interval_lines("replayed Met Office", r["interval"])
    out += ["## 6. Twenty flips to look at (6e)", "",
            "Largest change at the last run, at most one per date, event and region.", "",
            table(["place", "date", "event", "look", "now %", "blend %", "new outcome", "stored"],
                  [[f[k] for k in ("name", "date", "event", "look", "now", "blend", "outcome", "stored")]
                   for f in s["twenty"]])]
    t = s["ratings"]
    out += ["## 7. Against \"How was it?\" (6f, totals only)", "",
            f"{t['ratings']} ratings, {t['without_a_slot']} without a replayed slot. Too few to score.", "",
            table(["reader rating", "slots", "stood down now", "blend would", "newly stood down",
                   "newly let through"],
                  [[k] + [v[f] for f in ("slots", "down_now", "down_blend", "newly_down", "newly_through")]
                   for k, v in t["by_reader_rating"].items()])]
    return "\n".join(out)


# ---------------------------------------------------------------- run


def load_replays(rows):
    with np.load(oe.path("replay.npz")) as z:
        values, hourly = z["values"], z["ukmo_hourly"]
        if int(z["rows"]) != len(rows):
            raise SystemExit("replay.npz does not match the stored runs: assemble again")
    return values, hourly


def analyse(rows, values, hourly, tables, stations, ratings):
    """Every figure of the report. ``values`` [row, margin, point, model]; ``hourly`` [row, margin, point]."""
    replays = {(m, h): cone_and_far((hourly if h else values[..., 0])[:, k])
               for k, m in enumerate(oe.MARGINS) for h in (True, False)}
    checks = match_check(replays, rows)
    chosen = best_variant(checks)
    s = {"rows": len(rows), "match": checks, "chosen": list(chosen),
         "passed": checks[variant_name(chosen)]["near"]["all"].get("within_20", 0.0) >= MATCH_FLOOR}
    last = oe.last_runs(rows)
    dates = sorted({r["date"] for r in rows})
    span = (date.fromisoformat(dates[-1]) - date.fromisoformat(dates[0])).days + 1
    s.update(slots=len(last), places=len({r["location"] for r in rows}), first_date=dates[0],
             last_date=dates[-1], dates=len(dates), span_days=span,
             regions=sorted({r["region"] for r in rows}))
    if not s["passed"]:
        return s, []
    k = oe.MARGINS.index(chosen[0])
    used = values[:, k].copy()
    if chosen[1]:
        used[:, :, 0] = hourly[:, k]
    new, new_far = blended(used, *tables)
    now, now_far = column(rows, "near"), column(rows, "far")
    valid = ~np.isnan(now) & ~np.isnan(new)
    s["rows_left_out"] = int((~valid).sum())
    slot_index = [i for i in last.values() if valid[i]]
    slot_rows = [rows[i] for i in slot_index]
    at = np.array(slot_index)
    s["per_row"] = flip_tables(rows, now, now_far, new, new_far)
    s["per_slot"] = flip_tables(slot_rows, now[at], now_far[at], new[at], new_far[at])
    s["days"] = day_context(rows, now, new, slot_index)
    met = replays[chosen][0]
    both = ~np.isnan(met) & ~np.isnan(new)
    ends = np.zeros(len(rows), bool)
    ends[list(last.values())] = True
    s["replayed_now"] = {"slot": flips(met, new, both & ends), "row": flips(met, new, both)}
    s["reasons"] = reasons(rows, flipped(now, new, slot_index)[1])
    s["cost"] = rating_cost(rows, now, new, slot_index)
    s["right"] = who_was_right(rows, slot_index, stations, now, new, met)
    s["twenty"] = twenty(rows, now, new, slot_index)
    listed = {(f["name"], f["date"], f["event"]) for f in s["twenty"]}
    shown = [i for i in slot_index if (rows[i]["name"], rows[i]["date"], rows[i]["event"]) in listed]
    s["source"] = {"all": flip_source(rows, now, new, met, slot_index),
                   "twenty": flip_source(rows, now, new, met, shown)}
    s["ratings"], lines = rated_slots(rows, last, ratings, now, new)
    return s, lines


def write(path, text):
    with open(path, "w") as fh:
        fh.write(text)


def main():
    rows = oe.rows_now()
    values, hourly = load_replays(rows)
    with open(CHOICE) as fh:
        choice = json.load(fh)
    stats, lines = analyse(rows, values, hourly, (choice["table_cone"], choice["table_far"]),
                           oe.near_stations(rows), read_ratings())
    os.makedirs(DATA_OURS, exist_ok=True)
    write(os.path.join(DATA_OURS, "stats.json"), json.dumps(stats, indent=1, sort_keys=True) + "\n")
    write(os.path.join(DATA_OURS, "report.md"), render(stats))
    if lines:
        write(oe.path("rated.md"), private_table(lines))
    print(render(stats))


if __name__ == "__main__":
    sys.exit(main())
