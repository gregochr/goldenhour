# Ask PhotoCast: suggested follow-ups, and whether to keep the ready answers

Status: PROPOSED 2026-12-27, for the owner to read. Nothing is built.

## 1. Why

The owner explores when using Ask, and finds the built-in questions too specific. What the code and the November
measurements say:

- **The ready questions are nearly all one question.** Six of the eight are a version of "where or when is best?". The other
  two are rare events and snow on the tops.
- **They cannot be personal.** They are answered ahead of time, once per scope, for every reader.
- **The typed log agrees.** Of 43 typed questions in 90 days, about 14 were about one named place, about 7 about somewhere
  close to home and one about favourites (`ask-question-buttons-plan.md` §1). What the other 21 or so asked is not recorded
  here, and should be read before part A is built (§6).
- **Nothing leads on from an answer.** The buttons of #2702 ask about home, the reader's places and the last place opened.
  None of them uses what the answer said.

## 2. Part A: follow-ups drawn from the answer

Under an answer, up to three buttons built from its own picks:

| Button | Question sent | Shown when | Ask's tool for it |
|---|---|---|---|
| Why Bamburgh? | Why is Bamburgh rated 4★ for Saturday's sunrise? | the answer has a pick | `look_up_place` returns the forecast's own reason |
| Bamburgh or Low Hauxley? | Which is better for Saturday's sunrise, Bamburgh or Low Hauxley? | two picks for the same window | `look_up_place` for each |
| Is another day better? | Is Bamburgh better at another sunrise or sunset in the next few days? | one pick, or picks for different windows | `look_up_place` over the windows |
| Closer to home? | Where is best near home for Saturday's sunrise? | a home is set | `rank_spots` with `nearHome` |

- **A1 No model call to make them.** The browser words them from facts already served with the answer. Offering them costs
  nothing. `submit_answer` has no suggestions field on purpose, and that stays.
- **A2 Each question stands on its own.** It names the place and the window. If the forecast has been rebuilt, the server
  drops the conversation so far, and "is it better on Sunday?" would then mean nothing.
- **A3 Only questions Ask can answer.** "What could spoil it?" was considered and left out: no tool returns a risk, so the
  answer would be a guess or "Not in the forecast".
- **A4 They replace #2702's three buttons under an answer that has picks.** Those three stay on the opening view, and under
  a reply with no picks. There are never more than three at once.
- **A5 First version, sunrise and sunset picks only.** Night picks get none, as in #2702 (B3).
- **A6 The rest follows #2702:** "uses 1 question" is said, a window that has passed offers nothing, names the server would
  refuse are left out, focus is kept, and the button for the question on screen is hidden.
- **A7 They work after a ready answer too.** Opening a ready answer is free, so it becomes a starting point to explore from.

## 3. Part B: one open question to start from

Add "Worth going out?" to the opening view. It sends "Is it worth going out in the next few days?", which Ask's rules
already cover (`list_windows`, then say plainly whether it is a stay-home spell). As a button it costs only when pressed.
As a ready question it would cost on every forecast run.

"What's unusual in the next few days?" is not added: the ready question "Any rare events coming up?" already asks it.

## 4. Part C: are the ready answers worth buying?

- **What they cost.** In the November test 23 answers cost $0.0109 on Haiku 5.5, against $0.2576 on Haiku 4.5. They have run
  on Haiku 5.5 since December (`ask-ready-am-or-pm-picks-plan.md`). At three or four runs a day that is an estimated $1 to $3
  a month. The real figure is `readySpendUsd` on `GET /api/admin/ask/metrics`, and has not been read for this plan.
- **Whether they are used is unknown.** Opening one makes no request, so nothing records it.
- **Do they save money by answering common questions once?** That was the premise. Two things count against it today:
  - *The bill comes whether or not anyone asks.* At about 0.1p a typed question, $1 to $3 a month is the price of very
    roughly 750 to 2,300 typed questions. They save money only above that many presses a month that would otherwise have
    been typed. The log shows about 14 typed questions a month, from one reader.
  - *People may not ask the same things.* About half of the logged questions depended on the reader or a named place, which
    a shared answer cannot cover. One reader is not proof, so this is a guess about other readers.
  - Typed questions with no personal part are already shared for a short time (the typed cache), so some of the saving
    exists without the ready answers.
- **What they do give** is an instant, free first answer, and a hint of what Ask can do. That is the case for keeping them.
- **The choice:**
  1. Keep buying them ahead of every forecast. Instant, but the cost is fixed and most answers may go unread.
  2. Buy one when it is first pressed, then share it until the forecast changes. This is the version that fits the premise:
     cost follows use, and more readers make each answer cheaper. The first press waits several seconds. The typed cache
     already shares an answer for 30 minutes, so this extends something that exists; its limits (readers with favourites
     in scope skip the shared answer) need checking first.
  3. Stop buying them. The opening view is then buttons only.
- **Recommendation:** keep them for now, because the sum is small, and count presses (a daily total per question, no reader
  recorded) as part of the build. After a month: any that are not pressed go; if other readers have arrived and press them,
  move to option 2; if nobody does, option 3.

## 5. What it costs to run

A press costs what a typed question costs (about 0.1p, `ask-question-buttons-plan.md` §6) and one of the reader's 30 a day.
There is no new daily cost.

## 6. Order

1. The owner releases #2702 and tries its buttons. They are merged and have not been used yet.
2. Read the 43 typed questions on production, and change §2's table if they show a better follow-up.
3. Build A and B as one frontend PR, with an adversarial review. No prompt or answer-schema change is expected. The press
   count in part C is a second, small PR with a server side.
4. After release, try each question once for real: local tests use a stand-in for Claude, so they prove the screen, not the
   answers.
5. Decide part C about a month later.
