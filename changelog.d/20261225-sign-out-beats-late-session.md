### Fixed — A late password change or session refresh no longer signs you back in

If you pressed "Sign out" while a password change, or the "Refresh session" button, was still waiting for the
server, the late answer signed you back in. That answer is now ignored, and the session it carried is cancelled.
This does not yet cover the automatic refresh that runs in the background.
