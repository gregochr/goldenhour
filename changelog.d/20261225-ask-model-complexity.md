### Refactor — Ask model and conversation reducer split into smaller functions

The Ask reducer's longer cases and the pick-card builders are now small named functions. Nothing is drawn or
answered differently, and an action that changes nothing still returns the same conversation.
