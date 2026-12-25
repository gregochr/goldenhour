### Fixed — a slow sign-in renewal could undo a sign-out or disturb the next reader

If you signed out while the app was quietly renewing your sign-in, the late answer could sign you
back in. If somebody else had signed in on the same browser by then, the app could send their
requests as you, or sign them out. A late answer is now ignored, and any sign-in it brought is
cancelled on the server.
