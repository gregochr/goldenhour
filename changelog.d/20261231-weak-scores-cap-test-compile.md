### Fixed — backend tests compile again

Test only: the inversion persistence test now passes the weak-scores cap to `ForecastResultHandler`,
whose constructor gained it in a change merged alongside the test.
