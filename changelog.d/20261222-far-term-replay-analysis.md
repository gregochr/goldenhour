### Added — instruments to judge the Haiku 5.5 model replays

`scripts/measurements/far-term-replay/` holds a read-only export of stored Haiku T+2/T+3 sky prompts and
a script that judges a replay of them on Haiku 5.5, Haiku 4.5 and Sonnet 5.5 against six pass bars
fixed in advance. A second script judges the Near-Term replay (Haiku 5.5 twice against a fresh Sonnet 5.5)
against that stage's bars. Neither changes anything the app does.
