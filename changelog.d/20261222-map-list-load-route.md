### Refactor — the map list door and the load-time map route move out of the shell

The map list door's ref refresh (`useMapListDoorRef`) and the load-time `#map` route (`useMapLoadRoute`) now live in two small hooks, each called at the slot of the code it took, with no visible change. `WindowFirstShell.jsx` sheds 14 counted lines (1,249 to 1,235); the suppression sum is unchanged (324 to 324 on main as of this change).
