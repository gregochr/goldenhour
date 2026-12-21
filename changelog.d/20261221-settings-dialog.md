### Refactor — App's settings dialog moves into its own hook and host

The settings dialog's state (open flag, the field it lands on, the focus fallback, the sub-region save counter and the chunk warm-up) moved out of `App.jsx` into `hooks/useSettingsDialog.js`, and its lazy mount (`ChunkErrorBoundary`, `Suspense` stand-in and `UserSettingsModal`) into `components/app/SettingsDialogHost.jsx`, with no visible change; `App.jsx` falls from 500 to 473 counted lines and `AppInner` from 312 to 286 (no suppression row changes: frontend sum 325 before and after on main as of this change).
