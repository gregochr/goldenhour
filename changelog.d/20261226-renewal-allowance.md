### Fixed — a lost sign-in renewal answer no longer signs you out everywhere

If a sign-in renewal's answer is lost on the way (a dropped connection, or a browser closed at the wrong
moment), the server now accepts the same request once more for 60 seconds, provided the new token it issued
has not been used. After signing out, or changing or resetting a password, an old sign-in token is simply
refused without ending your other devices' sessions.
