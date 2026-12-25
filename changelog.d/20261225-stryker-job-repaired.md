### Fixed — the weekly frontend mutation run can start again

Every first letter of a `src/utils` file name now has a shard, so a new file (the first was
`withDefaults.js`) no longer stops the run, and a test runs the workflow's shard check on every pull
request. Stryker no longer rewrites `index.html` during a run, which had failed the first test pass of
three shards on the boot script's security hash.
New tests pin module tables and behaviour the run found unguarded in shards 2, 6, 8 and 9. Shards 2, 6
and 9 are expected back over their floors. Shard 8 is expected to stay just under 97: its remaining
survivors are unreachable guards and fallbacks, listed in the frontend mutation testing plan.
