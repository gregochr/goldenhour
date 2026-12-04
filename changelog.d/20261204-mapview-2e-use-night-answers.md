### Engineering — MapView: the night-answer fetch layer moves to useNightAnswers

MapView's night-answer fetches (the live aurora scores, the stored-aurora and astro answers with their retry ladder, the available-dates lists, the Lite nights poll and the multi-night preview runs) now live in `hooks/useNightAnswers.js`, composed of small hooks with their own tests. No behaviour, request or timing change; this is Phase 2e of the code-quality plan.
