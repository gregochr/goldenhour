### Fixed — the map's rated count no longer paints over the pill's caret on a phone

On a phone, a thin-sample window printed `Worth it · 72 rated` on one line. The line was wider than its cell, so
the count was painted over the window control's caret and the day label was crushed. The count now sits on the
cell's free second line: under the word, or beside the drive scope (`≤45m · 72 rated`) when the verdict is scoped.
A pill with a count also tightens its spacing and hides the pick medallion (screen readers still hear it). On the
narrowest phones a scoped verdict with a count can still ellipsise the day label. Desktop and tablet are unchanged.
