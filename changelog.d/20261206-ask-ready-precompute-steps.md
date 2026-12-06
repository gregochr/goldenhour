### Refactor — AskReadyPrecompute's long methods become named steps

`AskReadyPrecompute.runOne` is split into named steps: the engine call, the outcome screen, the relevant part, the may-it-be-stored checks and the store write. Behaviour is unchanged; the code-metrics budget falls by 3 (281 to 278 on main as of this change).
