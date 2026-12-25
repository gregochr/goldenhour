### Refactored — big seas and marine refresh split into smaller methods (backend debt A6)

`BigSeasBuilder`, `MarineClient` and `MarineWaveRefreshService` are split into named private methods, with one
private record for a marine fetch pass. Behaviour is unchanged; new characterisation tests pin it. The code-metrics
budget falls from 67 to 62.
