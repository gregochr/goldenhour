### Refactor — the sign-in gate's emailed-link handling moves into its own hook

The password-reset, email-verification and waitlist-invitation tokens that `AuthGate` reads from an opened link, and the two effects that clear them once a reader is signed in, moved out of `App.jsx` into `hooks/useAuthLinkTokens.js`, with no visible change; `App.jsx` sheds 16 counted lines (548 to 532) and its `max-lines-per-function` suppression row drops (frontend suppression sum 327 to 326 on main as of this change).
