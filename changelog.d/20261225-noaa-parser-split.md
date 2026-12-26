### Changed — reading NOAA's space weather replies has its own class

`NoaaSwpcClient` fetches and caches; the new `NoaaSwpcParser` reads the replies, and the aurora
viewline is built in named steps. No behaviour change: the same values, ages and log lines.
