### Fixed — a sign-in renewal sent twice no longer signs you out everywhere

If a browser sends a sign-in renewal again because the answer was lost on a dropped connection, the server now
accepts it once more for 60 seconds, provided the new refresh token it issued has not been used. The sign-in
tokens issued before then stop, so your other devices renew once by themselves. After signing out, or
changing or resetting a password, an old sign-in token is simply refused without ending your other devices'
sessions.
