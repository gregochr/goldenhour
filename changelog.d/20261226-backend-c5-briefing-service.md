### Changed — `BriefingService` split into smaller classes

The served briefing's memo and shared build (`ServedBriefingFlight`), the simulated eclipse laid over a
response (`SimulatedEclipseOverlay`) and a build's bulk score and triage resolvers
(`BriefingBulkResolvers`) moved out of `BriefingService` into package-private classes. No behaviour
changed.
