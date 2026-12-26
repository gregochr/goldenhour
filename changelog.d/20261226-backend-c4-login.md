### Changed — signing in is written as the list of steps it takes (backend debt C4)

No behaviour change. `AuthenticationService.login` now reads as its steps: resolve the accounts, drop the locked
ones, take the fallback budget, compare the password, then refuse or sign in. The steps are private methods of the
same class, in the same order and making the same calls.
