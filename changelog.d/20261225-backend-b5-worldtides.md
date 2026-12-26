### Changed — the WorldTides ingestion service is split in three

`WorldTidesIngestionService` was 513 lines of code. The choice of which span to fetch now lives in `TideFetchWindows`,
and the comparison of a fetch with the previous one in `TideSourceComparison`, both package-private helpers built inside
the service's constructor. Neither calls WorldTides or writes a row, and nothing about the requests, the stored rows or
the log lines changes: new tests of the calls in order, written on the old code, pass unchanged.
