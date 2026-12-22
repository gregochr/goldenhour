### Refactor — the map view header's Find and origin controls move out of the shell

The map view's Find button, origin chip, away-from-home button and the phone's origin button now live in three small components under `components/shell/` (`MapScreenFind`, `MapScreenOrigin`, `MapScreenOriginFact`), and `WindowFirstShell` renders them where the markup was; nothing on screen changes. The shell sheds 47 counted lines (1,235 to 1,188), and its suppression row stays at four rules (324 on main as of this change, before and after).
