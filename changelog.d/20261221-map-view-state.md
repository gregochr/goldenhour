### Refactor — the map view's state moves out of the shell into useMapViewState

The map view's state (open or closed, the pane latch, the route and note), the render-phase release of a view whose pane is withdrawn, the open ref, the two map focus layout effects and the screen's two focus targets now live in `useMapViewState`, with no visible change. `WindowFirstShell.jsx` sheds 27 counted lines (1,350 to 1,323); the suppression sum is unchanged (324 to 324 on main as of this change).
