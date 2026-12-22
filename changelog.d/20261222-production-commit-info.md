### Fixed — production did not report which commit it was running

`/actuator/info` had no `git.commit`, and the status panel showed no commit or build date. The production image is
built without `.git`, where the git-commit-id plugin still writes a `git.properties` holding only its comment line,
so Spring made an empty `GitProperties` bean that both readers trusted. Both now ask whether that bean names a commit
and otherwise use the `GIT_COMMIT_*` values the deploy bakes into the image. The status panel no longer says
"on unknown" when there is no branch.
