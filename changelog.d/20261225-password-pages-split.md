### Refactor — the sign-in and password pages share their parts

The sign-in, forced password change, forgot-password and reset pages are each split into a hook and a short
view. The human check, the labelled password field and the password rules are now written once and used by
registration and the waitlist too. Nothing on screen or on the wire changes; four size-limit suppressions go.
