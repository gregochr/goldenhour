### Refactored — big seas and marine refresh split into smaller methods (backend debt A6)

`BigSeasBuilder`, `MarineClient` and `MarineWaveRefreshService` are split into named private methods, with one
private record for one pass over the sunrise and sunset rows. Behaviour is unchanged; new characterisation
tests pin it. The code-metrics budget falls from 60 to 55.
