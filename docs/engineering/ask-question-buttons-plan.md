# Ask PhotoCast: question buttons in the conversation

Status: reviewed 2026-12-26 (two adversarial reviews; section 7 records what they changed). One PR, built after `fix/ask-footer-wording` has merged.

## 1. Why

The question log for the last 90 days holds 43 typed questions, all the owner's. About 14 ask about one named place,
about 7 ask for somewhere close to home, and one asks about their favourites. A Ready answer is shared by every reader, so
it can answer none of these. The owner chose version A of the design
(https://claude.ai/artifact/6v5bDaUVPjMCZpSZjAWzmj): buttons inside the conversation, not fixed above the field (that stacks
a third row over the input) and not a scope setting (an extra step, and no help for one place).

## 2. What is built

| Button | Mark | Question sent | Shown when |
|---|---|---|---|
| Best near home? | the app's existing home mark | Where is best near home for tomorrow's sunrise? | `homePlace` is known and set |
| Best of my places? | `shared/BookmarkMark` | Which of my places is best for tomorrow's sunrise? | `useFavourites()` has `status === 'ready'` and `locationIds.size > 0` (enabled places and area members, never `placeIds`) |
| How is Low Hauxley? | pin | How is Low Hauxley for tomorrow's sunrise? | a place was opened in this map visit and it is briefed for the window |

- **B1 Place.** Empty phase: above the Ready questions, headed "Ask about tomorrow's sunrise". After an answer or a "Not in
  the forecast" reply: under its footer, headed "Ask next about tomorrow's sunrise". Rendered by `AskConversation` after BOTH
  the `ask-live` and `ask-restored` containers, never inside `AskReply`, so it is not announced with the answer. Absent while
  busy, in the plan view and over an error. A `role="group"` labelled by its heading.
- **B2 The window.** Heading and question name the window the NEXT question carries (`useAskRequestContext`, less one the
  reader removed): "this morning's sunrise", "this evening's sunset", "tomorrow's sunrise", "Tuesday's sunset". With no
  window: "Ask about the next few days" and "Where is best near home over the next few days?". One pure helper works from
  the window id and `ukDateStr()`, never the chip's label or `new Date()`. The group redraws at UK midnight, and a press
  whose words would differ from those drawn redraws instead of sending. A past window hides the whole group.
- **B3 No nights.** On an astro or aurora window the whole group is absent. `look_up_place` knows solar windows only,
  `rank_night_spots` has no `favourites`, and before dawn "tonight" is yesterday's night. Night buttons are a later piece.
  A travel day's window hides the group too (the server drops it), and a travel day's slot does not count for the place.
- **B4 The place is the last one opened, not the one open now.** Opening Ask on a phone clears the open place, and in the dock
  an open place covers Ask, so the open one is almost never beside the button. The pane publishes the resolved location's
  name as `placeName`: kept when the selection is cleared by any route, replaced when another place opens, dropped when the
  map view closes. It is published only while that place has a slot in the window (with no window, any slot), so a wood
  briefed at dawn only is never asked about at sunset. It is null off the map view. The button is hidden when `ask.question` is already the
  exact sentence it would send, when the sentence is over 200 code points, and when the name holds a character the server refuses.
- **B5 Scope.** All three send `regionIds: []`: home, bookmarks and a named place are each their own scope. While the map's
  scope is narrower, the heading adds ", all regions", because the chip beside it names the narrower one. The chips over the
  answer say all regions. A later typed question returns to the map's own scope; accepted.
- **B6 Sending.** The handler starts with `if (ask.typedDisabled || ask.phase === 'busy') return`: `askTyped` guards neither.
  Then focus moves to the conversation root, then `askTyped`. The group is absent while `typedDisabled`. If the group or a
  focused button goes without a press, focus is parked on the root.
- **B7 Controls.** `.wf-btn .wf-btn--secondary` with one scoped rule: `min-height: var(--side-ctl-h, 44px)` (34 px only in the
  fine-pointer dock), `max-width: 100%`, wrapping text, `padding-block`, and a mark that does not shrink. Long names wrap,
  never truncate.
- **B8 Cost is said.** The heading row carries "uses 1 question", as the Ready heading beside it carries "free".

## 3. How

- `utils/askQuestionButtons.js` (new, pure): the window words, the sentences and the offer rules.
- `components/ask/AskQuestionButtons.jsx` (new): reads its own hooks; `AskConversation` passes `view`, `viewLabel` and
  `keepFocus` only (it is near its line limit).
- `placeName` passes through `MapView.jsx`, `hooks/useMapAsk.js`, `utils/askMapContext.js` and
  `hooks/useAskRequestContext.js`. `hooks/usePaneAsk.js` only if its types need it.
- No backend main code, prompt, schema or configuration change.

## 4. Tests

- Window words: every case, the UK midnight edge, a malformed id, no window, a night (group absent).
- Offer rules: each condition on and off, a disabled-only bookmark, an area-only bookmark, a place with no slot in the window.
- The place button on each surface: phone peek (open a place, open Ask, see it); dock (open, Back to Ask, see it); another
  place replaces it; closing the map drops it; absent on This week.
- Component: exact text, heading and names; the exact arguments to `askTyped`; both guards; focus after a press and after the
  group goes; outside `ask-live` for fresh and restored answers; a refusal puts the answer and the group back.
- Backend, test only: the three sentences, in every window form, match no Ready question.
- `askDockScaleCascade.test.js` for the height. E2E smoke: at 320 and 390 px, no horizontal overflow and targets of at least
  44 px. It sends no question.

## 5. Documents in the same PR

`screen-spec.md` (a dated line), `reference/ask-photocast.md`, `reference/map-tab.md` (the published place),
`reference/architecture-decisions.md` (the licensed derivation), `landing/guide/ask-photocast.html`,
`landing/guide/your-places.html#ask`, `landing-screenshots-to-replace.md`, `changelog.d/`.

## 6. Cost and what is not verified

A press costs what a typed question costs (about 0.1p) and one of the reader's 30. There is no daily cost. The local stub
engine proves the screen, not the answers: the three sentences need one real try each after release.

## 7. What the reviews changed

The open place became the last opened (it could never show on a phone, nor in a dock under about 1,660 px). Nights were
cut. The bookmark rule uses enabled places. The place must be briefed for the window. The guards moved into the handler.
Target size and wrapping were fixed. Renaming "Map · Everywhere" was dropped: it mirrors the map's own Everywhere control and tells the
map from This week, so it needs its own change across Ask, the map and the guide.
The pull request's review added the redraw at UK midnight and hid the group on travel days.
