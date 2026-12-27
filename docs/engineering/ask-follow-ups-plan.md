# Ask PhotoCast: suggested follow-ups, and whether to keep the ready answers

Status: APPROVED 2026-12-27 (owner: "build the follow-ups, Worth going out and press counter"). §2 and §3 were tightened
against the code before building.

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

Under an answer, up to three buttons built from the conversation's own picks. First three that apply, in this order:

| Button | Question sent | Shown when |
|---|---|---|
| Why Bamburgh? | Why is Bamburgh rated 4★ for Saturday's sunrise? | the subject pick has a rating |
| Bamburgh or Low Hauxley? | Which is better for Saturday's sunrise, Bamburgh or Low Hauxley? | another pick is for the same window |
| Sunday instead? | Is Bamburgh better for Sunday's sunrise than Saturday's sunrise? | the next day has the same event in the briefing, not a travel day, and the place has a slot in it |
| Closer to home? | Where is best near home for Saturday's sunrise? | a home is set |

- **A1 No model call to make them.** The browser words them from facts already served. `submit_answer` has no suggestions
  field on purpose, and that stays.
- **A2 The subject.** The subject pick is the highlighted pick, else the first solar pick of the answer on screen. When the
  answer has no pick (a "Why" answer never has: `look_up_place` records no evidence, so the validator drops any pick made
  from it), the subject is the first solar pick of the newest earlier exchange in the session that had one, joined to the live briefing
  the same way (`buildPickCards`). So exploring continues past the first follow-up.
- **A3 Each question stands on its own.** It names the place and the window. If the forecast has been rebuilt the server
  drops the conversation, and "is Sunday better?" would then mean nothing.
- **A4 Why one named day.** `look_up_place` returns rows in window order, four at most when they carry detail, so "another
  day in the next few days" would be answered from the first two days only. Two named windows are two rows.
- **A5 Only questions Ask can answer.** "What could spoil it?" is left out: no tool returns a risk.
- **A6 They replace #2702's three buttons whenever there is a subject.** Those stay on the opening view, and after a reply
  with no subject. Never more than three at once. A question already asked in this session is not offered again.
- **A7 Sunrise and sunset picks only.** A night pick is never a subject. A pick whose window has passed, or whose slot has
  left the briefing, is not one either.
- **A8 The window.** The sentences name the pick's window, by the same words as `askQuestionButtons.windowWords`. The request
  carries that window id and `regionIds: []`, so the chips over the reply agree with the question. The "Sunday instead?"
  request carries no window id, because it is about two. The heading is "Ask next", with "uses 1 question".
- **A9 The rest follows #2702 (B1, B6, B7, B8):** names the server would refuse are left out, a press whose words have gone
  stale at midnight redraws instead of sending, focus is kept, absent while busy, over an error, in the plan view and while
  typed questions are off.
- **A10 They work after a ready answer too.**

## 3. Part B: one open question to start from

On the opening view only, first in #2702's row: "Worth going out?", sending "Is it worth going out in the next few days?"
with no window and no region. Ask's rules already cover it (`list_windows`, then say plainly whether it is a stay-home
spell). It is offered whether or not a home or bookmarks are set, so a new reader sees at least one button. #2702's three
stay, so the opening row can hold four. It is not drawn while the map's window is a night or a travel day, as the row is not.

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

### The press counter

- `POST /api/ask/ready/{id}/opened`, no body, 204. `{id}` must be a `ReadyQuestion` name, else 400 `INVALID`. Pro and Admin
  only by the existing `/api/ask/**` rule; 404 while Ask is off. It never touches the allowance, the rate limit or Claude.
- `ask_ready_open (opened_on, question, reader_role, opens)`, one row per UK civil day, question and role. `reader_role` is
  `ADMIN` or `PRO_USER`, taken from the caller's authority, because the decision after a month is whether anyone other than
  the owner presses them. No user id is recorded.
- The client sends it when a ready answer opens, without waiting, and ignores a failure. It is not sent in Rewind.
- `GET /api/admin/ask/metrics` gains `readyOpens`: every ready question as `{id, text, opens, adminOpens, proOpens}` over the
  window, zero included, and `readyOpensSince`, the first day anything was counted. A small read-only panel in Operations →
  Runs → Cost trends asks for `days=30` and shows the two counts in "You" and "Pro" columns, "Counted since …" while counting
  is younger than the window, how many typed questions a ready answer covered (`outcomes.READY_MATCH`), and the ready and
  typed spend in pounds, so nobody has to call the endpoint. The client's count never renews a session: a 401 loses it.

## 5. What it costs to run

A press costs what a typed question costs (about 0.1p, `ask-question-buttons-plan.md` §6) and one of the reader's 30 a day.
There is no new daily cost.

## 6. Order

1. Two PRs, in either order: the follow-ups with "Worth going out?" (frontend only), and the press counter.
2. After release, the owner tries each question once for real: local tests use a stand-in for Claude, so they prove the
   screen, not the answers. The 43 typed questions are still unread and could change the table.
3. Decide part C after about a month of counts.
