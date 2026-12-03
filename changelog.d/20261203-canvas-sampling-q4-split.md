### Added — canvas sampling: split of the summer low-cloud bias

`scripts/canvas-sampling/q4split.py` re-cuts CS1's Q4 (the cone's low cloud against ERA5) by season, with an observer-point control, event, region, coastal, azimuth band, sea or land at the ERA5 sample point, ERA5's own cone range, lead and forecast level. It reads the same export, makes no fetches and reports no verdict.
