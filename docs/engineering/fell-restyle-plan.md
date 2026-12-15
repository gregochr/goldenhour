# Fell restyle plan

**Status:** draft for adversarial review, 2026-12-15. Source: the Claude Design handoff in
`docs/design/fell-restyle/` (`README.md` holds the token table and the four agreed refinements,
`CLAUDE_CODE_PROMPT.md` the phase-by-phase build brief, `Fell Screens.html` the prototype,
`screenshots/` the targets).

**Why:** a UX review on 2026-12-15 found that PhotoCast reads at a glance as "a Claude design":
serif wordmark over uppercase mono kickers, gold on warm near-black, outlined badges, middots.
Fell replaces the colour, type and finish, adds a light theme and makes a few layout fixes. The
structure, the flow, the heat-map cards and every feature stay.

**Owner rules that apply:** no feature flags and no old-theme fallback; whatever is replaced is
deleted in the same PR (code, CSS, tokens, fonts, tests, docs). Sonnet builds each phase in its
own worktree; one PR per phase, in order, each through CI and the Codex gate before the next.

## Phases

The detail of each phase is `CLAUDE_CODE_PROMPT.md`, F1 to F6. This plan holds only the
planner's amendments and decisions; where they disagree with the prompt, this plan wins.

| Phase | Scope |
|---|---|
| F1 | Type: Figtree, sentence case, no mono, no serif |
| F2 | Fell dark palette, tokens named by role, no stray colours |
| F3 | The heat ramp (`scoreRamp.js`), dark and light stop lists |
| F4 | Light theme and the Appearance setting |
| F5 | Layout fixes: warning chip, phone map top, place panel "Leave by", Further ahead month bar and browser list + detail, the header's light times |
| F6 | Guide, landing page and docs |

## Planner's amendments (before review)

1. **`screen-spec.md` is amended in the phase that changes it, not worked around.** At least:
   §3 Type (F1), §3 C7 tokens and C8 guard rules (F1 type sizes and kicker rules; F2 radii
   12 / 16 / 18), §3 Warnings (F5), §4 Masthead and §5 item 1 (F5, phone light times return),
   §5 item 6 (F5, the browser list + detail).
2. **Phone masthead light times reverse spec D4.** D4 removed them from the phone on purpose. The
   handoff puts the two golden times back, stacked, with no added height. This is the owner's
   call (README "agreed with Chris"), so F5 amends §4, §5, §6.4 and §10, and the guide.
3. **Leave by already exists** (`frontend/src/utils/leaveBy.js`, used by the spot card, the sheet
   and the map callout). F5 reuses it; it never adds a second derivation. Where the handoff's
   rule (start of the rated light, rounded down to 5 min) differs from `leaveBy.js`, F5 lists
   the difference and asks the owner before changing the shared function.
4. **Warnings.** `weather-warnings.md` forbids a Met Office icon or triangle; the level word in
   the official colour is the rule. The chip (level word on the official colour, black text) is
   checked against that reference and the Met Office style rules in F5's plan.

## Open questions for the owner

- F3: does the verdict ramp (`STOPS_VERDICT`, a user setting) still earn its place?
- F4: is the Appearance choice stored per user on the server (a settings column and migration),
  or per device in local storage? "No flash before first paint" needs a local copy either way.

## Review log

(filled after the adversarial review)
