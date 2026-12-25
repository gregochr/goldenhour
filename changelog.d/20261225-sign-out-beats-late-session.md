### Fixed — Signing out now stays signed out

If you pressed "Sign out" while a password change or a session refresh was still waiting for the server, the
late answer signed you back in. It is now ignored, and the session it carried is cancelled.
