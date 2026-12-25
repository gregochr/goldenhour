### Changed — CI and research scripts use `[[` for their tests

No behaviour change: SonarCloud's `[` findings are cleared in the CI, smoke-test and far-cloud research scripts. The
one count read back from a log (`run_option_a.sh`) is read as decimal, so a leading zero cannot turn it into octal.
`mvn-retry.sh` keeps one `[`, on the attempts limit taken from the environment.
