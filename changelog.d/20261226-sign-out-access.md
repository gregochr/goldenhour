### Fixed — signing out also ends the access issued by a renewal that was never received

- If a sign-out arrives with a token that a renewal had already swapped, the unused replacement is revoked
  as before, and its access token now stops at once too. Your other devices renew once by themselves.
