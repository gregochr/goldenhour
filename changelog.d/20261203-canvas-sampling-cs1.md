### Added — canvas sampling CS1: free re-cuts of stored forecasts

`scripts/canvas-sampling/` holds the offline analysis for phase CS1 of the canvas sampling plan: an
`export_canvas.sql` (the shared forecast export plus the 250 and 200 hPa far levels) and `cs1.py`, which answers
the plan's Q0 to Q4 from stored forecasts, ERA5 verification and outcome ratings. Q2 is the pre-registered test of
whether overhead canvas predicts the outcome better than the cone's, with a fixed verdict rule; it reports
INCONCLUSIVE until there are 15 rated date-events. No backend, frontend, migration or prompt change.
