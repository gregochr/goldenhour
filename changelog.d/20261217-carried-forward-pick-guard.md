### Fixed — a carried-forward rating beside a fresh low-cloud stand-down is no longer named a pick

When the afternoon cycle skips a place and leaves its morning rating standing ("tonight's evening
refresh re-rates it"), while a place within 5 km was stood down that same cycle for low cloud, the
neighbour guard now holds the carried-forward place back from being named a numbered pick, a Best or
a Plan window destination. The star stays everywhere, and the mark clears when the evening run rates
the place afresh. A visibility or rain stand-down does not count. The new
`photocast.neighbour-guard.carried-forward.enabled` switch (default on) turns only this rule off;
`photocast.neighbour-guard.enabled` still turns both off. Every place that says a pick was held back
now reads "out of line with the places beside it", which is true under both rules.
