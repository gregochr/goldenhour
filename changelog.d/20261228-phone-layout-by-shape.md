### Changed — a folding phone held open upright gets the phone layout

A window between 640 and 759px wide that is taller than it is wide (a folding phone open upright, an iPad mini upright,
a tall desktop window that narrow) now lays out as a phone does: the phone masthead, sheets, map controls and
full-screen Settings, Operations and plan page. The plan page fills that width instead of floating as a 560px column.
Everything else is unchanged, except a window exactly 639px wide, where the screen's two halves used to disagree and now
both use the phone layout. The plan page's own styles now load with the page, which keeps the first load smaller.
