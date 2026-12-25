### Changed — CI and research scripts use `[[`, and a bad Maven retry setting is refused

SonarCloud's `[` findings are cleared in the CI, smoke-test and far-cloud research scripts. The one count read back
from a log (`run_option_a.sh`) is read as decimal, so a leading zero cannot turn it into octal.

One behaviour change, in `mvn-retry.sh`: `MVN_RETRY_ATTEMPTS` must now be digits and at least 1, and
`MVN_RETRY_DELAY` digits (0 allowed). Anything else is refused with exit 2 before the command runs. Before, a
non-numeric attempts limit was never reached, so a transient failure was retried for ever. A value with a space or a
`+` sign, which was accepted before, is now refused too. Unset or empty still means 3 and 60.
