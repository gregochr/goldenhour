"""Synthetic data for the Phase 1 (``ml_``) tests: export rows, ``Rec`` objects and a seeded generator. Offline."""
import os
import random
import sys
from datetime import datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.normpath(os.path.join(HERE, "..")))
sys.path.append(HERE)
import ml_fake  # noqa: E402,F401  (path setup)
import md_common as mc  # noqa: E402
import ml_size as sz  # noqa: E402
import ml_study as ms  # noqa: E402
from helpers import raw_row  # noqa: E402

D = datetime.fromisoformat
VOTERS = ["icon_eu", "meteofrance_arpege_europe", "gfs_global"]
HOME = list(ms.HOME_IDS)


def event_for(date, ttype):
    return D(date + ("T18:10:00" if ttype == "SUNSET" else "T06:10:00"))


def urow(i, loc, date, ttype="SUNSET", y=False, cone=5, obs=5, cvo=None, cvh=None, lead_h=8.0, days=0,
         state="", rating=3, sky=None, trend=None, upwind=None, observed_at="auto", cv_id=1, mid=10, lat="54.8", **kw):
    """One export row for a P unit. ``y`` sets the ERA5 lows to 70 (else 10) unless ``cvo``/``cvh`` are given."""
    ev = event_for(date, ttype)
    run = ev - timedelta(hours=lead_h)
    if observed_at == "auto":
        observed_at = (ev.replace(minute=0, second=0) if ttype == "SUNSET" else ev.replace(minute=0, second=0)
                       + timedelta(hours=1)).strftime(mc.EVENT_FORMAT)
    return raw_row(i, run=run.strftime(mc.EVENT_FORMAT), event=ev.strftime(mc.EVENT_FORMAT), loc=str(loc),
                   date=date, ttype=ttype, days=days, state=state, low=cone, low_cloud=obs,
                   cv_observer_low_cloud=70 if y and cvo is None else (10 if cvo is None else cvo),
                   cv_horizon_low_cloud=70 if y and cvh is None else (10 if cvh is None else cvh),
                   cv_observer_mid_cloud=mid, cv_observed_at=observed_at or "", rating=rating,
                   sky_rating="" if sky is None else sky,
                   solar_trend_earliest_low_cloud="" if trend is None else trend,
                   upwind_current_low_cloud="" if upwind is None else upwind, loc_lat=lat, loc_lon="-1.5",
                   cv_id=cv_id, **kw)


def mk_rec(i, date, y, sl2, hi=False, b=False, voting=3, ttype="SUNSET", uk_err=0, month_override=None,
           observed_gap_h=0, e_obs=None, lead_h=8.0, w=1.0, loc="1", mid=10):
    """A ``Rec`` with chosen outcome, SL2 flag (voters 80/80/10 or 10/10/10) and number of voters voting."""
    rows = [urow(i, loc, date, ttype, y=y, rating=4 if hi else 3, sky=4 if hi else 3, lead_h=lead_h,
                 trend=70 if b else 10, mid=mid)]
    units, _ = ms.build_units(rows)
    u = units[0]
    if observed_gap_h:
        u.cv_observed_at = u.cv_observed_at + timedelta(hours=observed_gap_h)
    f = ms.FetchRow(i, str(loc), "Loc", u.lat, u.lon, u.az, date, ttype, u.event, u.run_at, "Y" if y else "clear", w)
    rec = sz.Rec(f, u)
    vals = ([80, 80, 10] if sl2 else [10, 10, 10])
    for k, m in enumerate(VOTERS):
        if k < voting:
            rec.L[m], rec.obs[m], rec.cone[m] = vals[k], vals[k], vals[k]
        else:
            rec.L[m], rec.obs[m], rec.cone[m] = None, None, None
    rec.e_obs = e_obs
    rec.uk_next = (u.obs_low + uk_err, u.cone_low + uk_err)
    rec.uk_primary_L = 5
    return rec


def gen_recs(seed=1, n_dates=150, per_date=4, p_sl2=0.12, y_sl2=0.85, y_non=0.05, p_hi=0.25, y_hi=None,
             sl2_nonhi_only=False, p_b=0.15, b_catches_y=False, month_effect=None):
    """Seeded recs over ``n_dates`` dates spread across April to September. ``month_effect`` maps a month to
    (p_sl2, y_prob) that then ignores SL2 within the month (a Simpson's-paradox set for criterion 7)."""
    rng = random.Random(seed)
    out, i = [], 1
    months = [4, 5, 6, 7, 8, 9]
    for d in range(n_dates):
        m = months[d % 6]
        date = "2026-%02d-%02d" % (m, 1 + (d // 6) % 28)
        for k in range(per_date):
            hi = rng.random() < p_hi
            ps, yp = p_sl2, None
            if month_effect and "2026-%02d" % m in month_effect:
                ps, yp = month_effect["2026-%02d" % m]
            sl2 = rng.random() < ps and not (sl2_nonhi_only and hi)
            if yp is None:
                yp = y_sl2 if sl2 else y_non
            if hi and y_hi is not None:
                yp = y_hi
            y = rng.random() < yp
            b = y if b_catches_y else rng.random() < p_b
            out.append(mk_rec(i, date, y, sl2, hi=hi, b=b, ttype="SUNSET" if k % 2 == 0 else "SUNRISE",
                              loc=str(1 + k)))
            i += 1
    return out
