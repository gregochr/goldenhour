### Refactor — App's postcode prompt moves into its own hook

The one-time "set your home postcode" prompt (its done and shown state, the render-phase latch that keeps it up once raised, and the Save and Not now handlers) moved out of `App.jsx` into `hooks/usePostcodePrompt.js`, with no visible change; `AppInner` sheds 17 counted lines (329 to 312), `App.jsx` falls to 500 counted lines and its `max-lines` suppression row clears (frontend suppression sum 326 to 325 on main as of this change).
