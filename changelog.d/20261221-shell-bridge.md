### Refactor — App's bridge to the window-first shell and the session-banner offset move into their own hooks

The screen the shell reports, the registered dialog closer and map-view openers, and the layout effect that keeps `--wf-session-banner-h` equal to the session notice's height moved out of `App.jsx` into `hooks/useShellBridge.js` and `hooks/useSessionBannerOffset.js`, with no visible change; `AppInner` sheds 16 counted lines (345 to 329) and no suppression row changes (frontend suppression sum 326 to 326 on main as of this change).
