### Changed — sign-in limits

- Sign-in counts failed attempts the same way for every name, whether or not it has an account.
- Each attempt takes its place in the count before its password is checked.
- A sign-in with no password, or only spaces, is answered "Password is required".
- A sign-in name that has no account is no longer written to the server log as typed.
