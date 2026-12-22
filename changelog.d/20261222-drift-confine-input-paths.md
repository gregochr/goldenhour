### Fixed — the drift script reads only from the folder it runs in

`drift.py` now confines its export paths the way it already confined `--out`: a `--forecasts` or `--dispositions`
file that resolves outside the working directory is refused before anything is opened. Nothing in the app changes.
