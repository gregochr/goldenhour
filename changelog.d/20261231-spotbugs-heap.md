### Fixed — SpotBugs has enough memory for the grown codebase

The backend build could pass every test and then fail because SpotBugs ran out of memory while writing its report. Its forked
JVM now has 1024 MB instead of the plugin's default 512 MB. Nothing about what it checks has changed.
