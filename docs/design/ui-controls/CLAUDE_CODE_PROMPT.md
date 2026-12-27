Implement `design_handoff_ui_controls/README.md`: one standard for every control in the app (close, header order, expand/collapse and navigation marks, buttons, choice controls, help, tokens), enforced by a guard test. `UI Controls.html` and `screenshots/` are the visual standard. The README's audit lists every site with its file.

Follow the repo's workflow in CLAUDE.md. Plan first: write `docs/engineering/ui-controls-plan.md` with phases U1–U4 and review it adversarially. Lenses must include:
- a11y (names, targets, focus return, `aria-expanded`/`aria-sort`);
- dialog stacking and Escape (`mapForeignModal`, `dialogHistory`);
- phone-only rules (`useIsMobile`, coarse pointer);
- the Ask peek's ✕ that also starts a new conversation;
- test churn (prefer `getByRole` names over test ids that change).

No feature flags. Be ruthless: each phase deletes the bespoke classes and glyphs it replaces, and empties its entries from the guard's allowlist.

1. **U1:**
   - `shared/CloseButton`, `shared/Chevron`, `shared/Caret`;
   - a `GuideLink` `size` prop;
   - the radius, height and type custom properties;
   - `controlsStandard.test.js`, starting with today's full allowlist and a reason per entry;
   - the screen-spec §3 "Controls" section;
   - one line in CLAUDE.md's cross-cutting invariants.
2. **U2:**
   - every close onto `CloseButton`, in the C2 header order;
   - the phone Ask peek splits into ✕ plus a labelled "New conversation";
   - the 14 old close classes deleted.
3. **U3:**
   - every disclosure onto `Chevron`/`Caret`, with no "Open ▴" or "Details";
   - in-app → becomes ›;
   - one segmented control.
4. **U4:**
   - radius, heights and type onto the tokens, surface by surface;
   - nothing under 9 px;
   - action pills become 9 px-radius buttons;
   - the guard's checks go strict.

**User guide (required in each phase):**
- grep `landing/guide/*.html` for the old control names and glyphs and update the copy;
- retake every guide shot where a changed control is visible, from a local build (illustrative data, "development build" caption, webp at 2×);
- list them in the PR.
Landing shots are retaken after U3 if they show a changed control.

Check the README's acceptance list in each PR. Attach before and after screenshots, desktop and phone, per surface touched.
