### Fixed — the map's rated count no longer paints over the pill's caret on a phone

On a phone, a thin-sample window printed `Worth it · 72 rated` on one line. The line was wider than its cell, so
the count was painted over the window control's caret and the day label was crushed. The count now sits on the
cell's free second line: under the word, or beside the drive scope (`≤45m · 72 rated`) when the verdict is scoped.
Every phone pill with a verdict, counted or not, now has tighter spacing and no divider before the verdict. The pick
medallion stays beside an unscoped count at 390px and up, and is hidden (screen readers still hear it) beside a
scoped one. The day label can still ellipsise on narrow phones, and at 320px a scoped pill with a count shows no
day label. Desktop and tablet are unchanged.
