### Refactor — BriefingAuroraSummaryBuilder's long methods become named steps

Tonight's aurora summary in the Daily Briefing is now built from small named steps, and the per-region aggregation lives in a package-private plain helper, so the builder's three code-metrics findings are gone (257 to 254 on main as of this change). Behaviour is unchanged.
