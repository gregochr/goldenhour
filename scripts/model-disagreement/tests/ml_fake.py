"""Offline pieces for the low-cloud (``ml_``) tests: a fetch fake that also serves ``meta.json``, a client
factory, and an export CSV writer. Reuses ``model_fake.ModelOM`` (which already serves Single Runs URLs).
"""
import csv
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.normpath(os.path.join(HERE, "..")))     # append: never shadow helpers.py and friends
sys.path.append(HERE)
import md_common as mc  # noqa: E402,F401  (appends P1)
import ml_common as ml  # noqa: E402
from helpers import raw_row  # noqa: E402
from model_fake import ModelOM  # noqa: E402

__all__ = ["MlFake", "make_client", "write_export", "export_rows"]


class MlFake:
    """``fetch(url)``: routes ``static/meta.json`` URLs to ``meta`` (a dict model-id -> body dict, else 404)
    and everything else to a ``ModelOM`` over ``provider``."""

    def __init__(self, provider, meta=None):
        self.om = ModelOM(provider)
        self.meta = meta or {}
        self.urls = self.om.urls
        self.meta_urls = []

    def __call__(self, url):
        if "/static/meta.json" in url:
            self.meta_urls.append(url)
            mid = url.split("/data/")[1].split("/")[0]
            if mid in self.meta:
                return 200, json.dumps(self.meta[mid])
            return 404, json.dumps({"reason": "Not found"})
        return self.om(url)


def make_client(cache_dir, fake, budget=10 ** 6, dry_run=False):
    """A SingleRunsClient with no pauses and no hourly waiting."""
    return ml.SingleRunsClient(cache_dir, budget, fetch=fake, pause_s=0, sleep=lambda s: None,
                               wait_for_hour=False, dry_run=dry_run)


def export_rows(dates, low=10, cone=10):
    """Export rows: one SUNSET T+0 unit per date (one location each), run 10:00, event 18:10."""
    rows = []
    for i, d in enumerate(dates):
        rows.append(raw_row(100 + i, run=d + "T10:00:00", event=d + "T18:10:00", loc=str(i), date=d, low=cone,
                            low_cloud=low, loc_lat="54.8", loc_lon="-1.5"))
    return rows


def write_export(path, rows):
    """Write rows (dicts of text cells) as a CSV with the union of their columns."""
    cols = []
    for r in rows:
        for k in r:
            if k not in cols:
                cols.append(k)
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)
