### Fixed — sign-in messages and ended sessions

- When PhotoCast cannot be reached, or the server fails, sign-in now says "We couldn't reach PhotoCast.
  Please try again." instead of "Invalid username or password." A refusal's own message is still shown.
- A sign-in or password change that gets back an empty or unexpected page now says the same, and
  stores nothing.
- After a failed sign-in the username stays in its box and the cursor goes to the password.
- When a session ends in one tab, other open tabs return to sign-in too, instead of showing errors.
- Signing in as someone else now signs out other tabs still showing the previous account.
- The line on the sign-in page now reads "You have been signed out. Please sign in again."
- The "session expires in N days" warning follows a renewal made in another tab.
- A browser that reports it is offline is no longer signed out because it cannot renew its session.
- An expired session no longer leaves your username or preferences behind in the browser.
