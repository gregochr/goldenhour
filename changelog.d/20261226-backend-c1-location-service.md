### Changed — split the location checks out of LocationService

`LocationService` was over the 500-line file limit. Its field checks and rules (new-location checks and entity
building, coordinates, types, heights, tide point and drive point) now live in a package-private `LocationFields`.
Every repository call, transaction, epoch bump and follow-up job stays in the service, and behaviour is unchanged.
New tests pin the column-scoped writes against H2 and the order of the checks. The code-metrics budget falls
from 9 to 8.
