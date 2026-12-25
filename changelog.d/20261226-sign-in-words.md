### Fixed — sign-in messages and ended sessions

- When PhotoCast cannot be reached, sign-in now says "We couldn't reach PhotoCast. Please try again."
  instead of "Invalid username or password." A message sent by the server is still shown as it is.
- A sign-in or password change that gets back an empty or unexpected page now says the same, and
  stores nothing.
- After a failed sign-in the username stays in its box and the cursor goes to the password.
- When a session ends in one tab, other open tabs say so the next time the server refuses them,
  instead of showing errors.
- The "session expires in N days" warning follows a renewal made in another tab.
- A browser that is offline is no longer signed out when it cannot renew its session.
- An expired session no longer leaves your username or preferences behind in the browser.
