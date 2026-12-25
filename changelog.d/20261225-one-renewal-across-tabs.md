### Fixed — having PhotoCast open in two tabs no longer signs you out everywhere

After a day away, two open tabs could both try to renew your sign-in at the same moment. The server
took the second attempt for a stolen pass and signed you out on every device. The tabs now take
turns, and the second one uses what the first was given. Closing or reloading a page in the middle
of a renewal now asks you to sign in again on that browser only, not everywhere.

A page that was still waiting on an answer when someone else signed in on the same browser can no
longer repeat that request under the new name, and one person's slow sign-in renewal is no longer
reused for another. If a renewal gets no answer at all for 40 seconds, you are asked to sign in
again on that browser.

Pressing "Refresh session" while the server cannot be reached now leaves you signed in, to try again.
The warning about your session expiring also goes away once the sign-in has renewed by itself.
