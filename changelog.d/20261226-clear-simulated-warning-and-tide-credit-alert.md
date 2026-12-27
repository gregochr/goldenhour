### Added — clear simulated weather warnings

Operations, Testing, Warnings has a **Clear simulated warnings** button beside the simulate form, shown when there is a
simulated warning to remove. Before, a simulated warning could only run out. It removes simulated warnings only; real
Met Office warnings cannot be touched.

### Added — an email when WorldTides refuses us

Admins now get an email when a tide refresh or tide history backfill stops because WorldTides refused us with 401,
402 or 403, usually because the credits are used up or the key is no longer accepted. It says what that means (tide
times will run out as the stored days pass) and what to do (check credits and key, then start the run again in
Operations). At most one a day while it goes on. One refused place among others that answered sends nothing. Before,
this showed only in Operations.
