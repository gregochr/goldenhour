### Refactor — AskSnapshotBuilder's long methods become named steps

The later-window build in `AskSnapshotBuilder` is split into named steps (no live tide, the Ask-window test, the later tides), with no change to what Ask reads. The backend code-metrics budget falls by 2 (212 to 210 on main as of this change).
