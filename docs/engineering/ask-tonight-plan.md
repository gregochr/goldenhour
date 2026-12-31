# Ask PhotoCast — a plain "tonight" means sunset first

Owner ask 2026-12-31. "Best near home tonight" was answered for the night sky, and only a Bortle figure gave it away.
Owner decision: **sunset first** — answer for sunset while it is still ahead, say so, and mention the night sky.
One PR.

## Cause

- `AskPromptBuilder.RULES` defines "tonight" only inside the night-question bullet, so the model reads it as astro.
- The prompt forbids asking the reader anything, and never asks the model to say which reading it took.
- `ReadyIntentRules` already reads "Best spot tonight?" as sunset, so the two paths disagree.

## Behaviour

A "plain tonight" question contains the word "tonight" and asks where to go or how good it is, without saying sunset
or a word of the night bullet (aurora, northern lights, stars, stargazing, Milky Way, dark skies, Bortle, clear
skies). Events ("anything special tonight?"), warnings, tides and snow keep their own rules. Typed questions only.

The reading is chosen in this order, over the question's own scope:

| # | State | Reading |
|---|---|---|
| 1 | The Map is on **tonight's** night row (`contextNight.date()` equals `nights.tonight()`) | night sky |
| 2 | In a thread, the latest exchange that has picks holds an astro or aurora window, and tonight's astro night has a spot in scope | night sky |
| 3 | Before dawn (`nights.tonight()` is before today) and that astro night has a spot in scope | night sky |
| 4 | Today's sunset is ahead and has a region in scope | sunset |
| 5 | Tonight's astro night has a spot in scope | night sky |
| 6 | Otherwise | none: no line, as before |

A Map row for tomorrow night decides nothing. Then:

- **Sunset**: the first sentence says "tonight's sunset"; the model calls `rank_spots` on that windowId and every
  pick is on it. This overrides the bestBet
  rule and the window the reader is looking at (the owner's was tomorrow's sunrise). If it is poor, say so and do
  not switch. When tonight's astro has a spot in scope, end with a short clause (under 8 words) saying they can ask
  about the night sky; the model must not call `rank_night_spots` for it. The 60-word trim may drop it: accepted.
- **Night sky**: the first sentence says "tonight's night sky"; use `rank_night_spots`.
- An explicit word always wins ("I meant sunset"). Row 2 is decided in code from the picks' window ids, never the
  replaced summary text; a solar latest exchange, or a thread with no picks, falls through. It was first left to the
  model by a conditional prompt sentence, and the paid run answered "and what about tonight?" after a sunrise
  exchange with astro picks. Both prompt lines say a follow-up such as "what about tonight?" counts.
- It is always a statement. "Assuming you mean <name>," may still open the sentence.

## Build

1. `QuestionWindows.tonightReading(question, snapshot, scope, contextNight, thread, now)` returns a package-private value:
   none, night sky, or sunset with its window id and whether to mention the night sky. None unless the normalised
   question has the whole word "tonight" or "tonights" (how normalising writes "tonight's"), and none when it has
   the whole word "sunset", "sunsets", "sunrise" or "sunrises": an explicit word wins in code too. "Ahead" is `now < eventTime` (UTC), not the 30-minute afterglow; a null
   event time is not ahead. `now` is the injected, Rewind-aware `Clock`, never the snapshot.
   Known limit: `eventTime` is the earliest across places, so far-western spots flip a few minutes early.
2. `SystemPromptRequest` carries the reading; `AskPromptBuilder` appends its lines to the per-question tail, typed
   only. The cached static prefix does not vary by time of day.
3. `RULES`: the night bullet's definition becomes 'In a night question, "tonight" is the night list_windows names as
   tonight, which before dawn is the night still running.' Nothing else in `RULES` changes.
4. `CaffeineAskAnswerCache`: a question with the word "tonight" is neither looked up nor stored unless today's
   sunset is ahead at that moment. No key change; this also closes the race of a conversation that straddles sunset.
5. `AskService` step 5: a question with the word "tonight" skips the Ready match for a sunrise or sunset Ready
   answer when the reading is night sky (the match runs only with no thread, so it passes an empty one). The Ready
   `NIGHT_SKY` match is unaffected, and so is a question naming
   sunset or sunrise (its reading is none, so "Best sunset tonight?" on the Map's night row keeps the Ready
   answer). "Tonight" here and in step 4 includes "tonight's"; the cache gate ignores the solar words.
6. The stub engine is unchanged.

Not changed: "Best spot tonight?" before sunset still gets the free Ready sunset answer, whose shared text does not
say "tonight's sunset".

## Tests

- `QuestionWindowsTest`: each row and the order; the latest-exchange rule (night latest, solar latest after an
  older night one, no picks, no astro in scope); one second before, at and after the event time; null event time;
  `Nights.NONE`; tomorrow's sunset never counts; out-of-scope sunset and astro; tomorrow's Map row; no "tonight".
- `AskPromptBuilderTest`: each reading's text, tail only, nothing for Ready, the reworded bullet.
  `AskSystemPromptRequestTest` calls the canonical constructor and needs the new component.
- Engine tests: the prompt sent before and after sunset with a fixed clock.
- `CaffeineAskAnswerCacheTest`: stored before sunset, missed after; finished after sunset, not stored; a question
  without the word is unaffected.
- `AskServiceTest`: "Best spot tonight?" is a Ready answer before sunset and not ten minutes after it.
- New paid `AskTonightRegressionTest` (tag `prompt-regression`, fixed clock, invariants only, never run locally):
  before sunset with tomorrow's sunrise as context and as the bestBet, picks are on tonight's sunset and the summary
  says "sunset"; "best for stars tonight" gives astro picks; after sunset gives astro picks; a plain "tonight" after
  a sunrise exchange gives sunset, as does the owner's own conversation; after an astro exchange it gives astro
  picks. The two before-sunset cases and the owner's run five times and need all five. No existing regression
  assertion changes.

`docs/engineering/reference/ask-photocast.md` and a `changelog.d/` entry go in the same PR.

## Follow-up: the server says the night-sky line (owner, 2026-12-31)

The paid run on #2841 had the model add the pointer in 3 of 15 sunset answers. The owner wants it every time, so the
server adds a fixed sentence and the model is told to leave it out.

**The line:** `Meant the stars? Ask about tonight's night sky.` appended as the last sentence of the summary.

**When** (`AskNightSkyLine.apply`, a pure helper beside `AskCompanionLine`), all of:

- the reading is SUNSET with `mentionNightSky` (tonight's astro has a spot in scope);
- the answer is OK (answerable) and carries no event cards;
- it has one or more picks, all on the reading's windowId; **or** it has no picks, its summary says "sunset", and the
  question names no other subject (whole words: tide, tides, tidal, snow, ice, frost, fog, mist, wind, rain, warning,
  warnings, event, events, eclipse, meteor, meteors, special, rare);
- the summary does not already say "night sky", "night skies" or "stargazing". Bare "stars" is not tested: the model
  may write a rating that way;
- the result fits `THREAD_SUMMARY_MAX_CODE_POINTS` (500), or a follow-up would be refused. The 60-word cap bounds the
  model's text and is **not** applied to this line: the model's words are never cut for it.

**The invited question must work.** "What about tonight's night sky?" was read as SUNSET, because only sunset and
sunrise words were exempt. `tonightReading` now also returns NONE when the question names a night subject (whole
words or phrases, normalised): night sky, night skies, star, stars, stargazing, star gazing, milky way, dark sky, dark
skies, clear sky, clear skies, bortle, aurora, northern lights, astro, astrophotography. The night bullet of `RULES`
gains "the night sky" and "astro", so the model takes such a question to `rank_night_spots`.

**The echo.** `sanitiseThreadSummary` removes the exact line from the end of an earlier summary before its 60-word
cut, so a fragment of it never reaches the next prompt.

**Where**

1. `AskConversation.submit`, after `AskCompanionLine`. The engine computes the reading once, before the first turn, and
   gives it to the conversation, so the prompt and the line cannot disagree if sunset passes mid-conversation.
2. `AskService.readyMatch`, on the response only, so a typed "Best spot tonight?" answered from the shared Ready row
   gets it too. The stored row and `GET /api/ask/ready` are unchanged.

**Prompt:** the sunset line's "End with a clause under 8 words ..." becomes "Leave the night sky out: a line about it is
added for you. Do not call rank_night_spots for it." Sent whenever the old clause was. The stub engine is unchanged.

**Tests:** `AskNightSkyLineTest` (each condition, both ways; punctuation at the join; the code-point bound; a 60-word
summary keeps all its words and gains the line); `QuestionWindowsTest` (every night subject gives NONE; the invited
sentence, with "tonight" and "tonight's"); the sanitiser strip; engine tests (added on a sunset answer, not after
sunset, not on an aurora or tide question); `AskServiceTest` (Ready match gains it, the Ready row does not, none after
sunset); the prompt text. `AskTonightRegressionTest`'s existing assertions stay as they are (only the owner changes
them); one new case asks "what about tonight's night sky?" after a sunset exchange and requires astro picks, 5 of 5. The
line itself is checked there by reading the answers the run prints.
