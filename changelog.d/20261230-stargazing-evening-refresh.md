### Changed — Stargazing scores are refreshed again in the evening

The evening forecast run (about 21:00 UK) now re-scores tonight's and tomorrow night's stargazing from the
weather it has just fetched, before Ask PhotoCast prepares its answers. In winter those scores were left on
weather from early afternoon.

A night is only replaced when every place in it can be scored again from a complete forecast; otherwise the
afternoon's scores stay. The afternoon scoring and the backup job are unchanged, and the overnight run does not
score. No extra Claude call. A little extra weather data is fetched when the run takes more than half an hour.
