### Fixed — npm audit: minimatch advisories

The frontend dependency audit failed on every PR after three new minimatch advisories (vulnerable range 7.4.0 to 11.0.7). The pinned minimatch under eslint, @eslint/config-array and @stryker-mutator/core, and the copy under glob, move from 11.0.4 to 11.0.10, with its helper `@isaacs/nonrecursive-glob-match` raised to 1.1.0. Development tooling only; nothing ships to users.
