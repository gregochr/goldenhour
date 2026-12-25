### Changed — smaller methods in eight clients and calculations (no change in behaviour)

The routing probe, the archive client, the comfort-hour reader, the drive-point check, the eclipse
and snowpack calculations, the CI usage reader and the scheduler's job reply are split into named
private methods. Golden figures (compared bit for bit) and golden JSON were written against the old
code first. Eleven code-metrics findings are gone.
