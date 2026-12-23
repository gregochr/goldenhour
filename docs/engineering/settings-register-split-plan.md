# Splitting `UserSettingsModal.jsx` and `RegisterPage.jsx`

**Status: settings in progress, registration not started (2026-12-23). Landed steps are in §9.** These are the last two of the four over-length files that follow
`shell-app-split-plan.md`. Both splits are **behaviour-preserving**, and every step follows that plan's §4 rules (pins first, a hook
keeps its slot, a drawn block keeps its mount condition in the parent, one PR per step).

**One departure from those rules:** rule 2 says a test that reads source text is honoured by keeping that text in place. Here that would block
the split, so the scans in §4 are widened to the new folders instead. Each PR body that does so says it.

Surveyed at `a5c5cebcf`, then amended after a review against #2416 (settings bug fixes) and `fix/register-form-gaps`. **Line numbers are from
`a5c5cebcf` and have moved**: go by the names. `USM` = `frontend/src/components/UserSettingsModal.jsx`, `RP` =
`frontend/src/components/RegisterPage.jsx`. Counts are lines / statements / complexity with the repo's ESLint config.

**Order:** settings after #2416 merges. Registration after `fix/register-form-gaps` and `feat/verify-email-username` merge, and after its §2.2, §3.2 and
§5.2 are surveyed again: they predate both. The two files share nothing, so either series can run beside the map work.

**In short**
- **Both files are forecast to clear all four of their suppression rows.** Throwaway prototypes of the code before the bug fixes did, and every new file
  was clean. It is a forecast until re-measured on today's code.
- Prototype behaviour: 539 of 542 related tests pass. The 3 failures are source-text pins in `fieldClass.test.jsx`, which stop matching once the JSX leaves `USM` (§4). S1 settles them.
- Seven PRs for settings, four for registration. Neither file has MapView-style obstacles: no early return above hooks, no render-phase ref or state writes.
- Eight bugs found (§7). The worst: tabbing onto the radius slider saves a radius the reader never chose.

## 1. Measured size

| | file (max 500) | main function (80 / 40 / 15) | suppression rows |
|---|---|---|---|
| `USM` (1,130 physical) | 776 | 725 / 84 / 73 (line 80) | 4 (`eslint-suppressions.json:218`) |
| `RP` (646 physical) | 548 | 514 / 44 / 46 (line 54) | 4 (`:140`) |
| **`USM` prototype** | **96** | **74 / 15 / 12** | **0** |
| **`RP` prototype** | **98** | **72 / 13 / 13** | **0** |

No other function in either file breaches a limit. Largest today: `handleRefresh` 27/19/10 (USM:422), `handleRegister` 33/23/12 (RP:134).
Inline disables: USM none; RP one, `jsx-a11y/no-autofocus` (544), which stays with the HOME step.

After the bug fixes, measured in review: `USM` 790 file lines, main function 737 / 85 / 75 (#2416); `RP` 566, 531 / 47 / 55 (`fix/register-form-gaps`).
`handleRadiusCommit` is now 19 / 13 / **15**, at the complexity limit, so it moves verbatim, second parameter included.

## 2. Clusters

### 2.1 Settings

"Leaves" is the cluster's share of the main function or file, before the calls that replace it.

| cluster | state, refs, handlers | JSX | leaves | reads / gives |
|---|---|---|---|---|
| Read on opening | 85, 95-96, 100, 216-243, 263-267 | loading/failed 631, 1040 | 26/5/0 | **seeds five clusters**: settings, marketing, postcode, radius, drive-time postcode |
| Focus landing | 186-189, 202-214; `LANDING_TARGET` 67, `isFocusOrphaned` 74 | `viewRef` in all three views | 20/3/0 | gives `setFocusRequest` to save, refresh, dismiss, delete |
| Appearance | none here | 630 | - | own component, outside the fetch branches |
| Profile | 545 | 636-649 | 20/1/4 | reads `settings` |
| Home location | 99-101, 125-135, 190, 269-342, 462, 543 | 664-769 | 157/15/19 | writes `settings`; a save clears the radius error; writes the drive-time postcode; reports `onHomeSaved` |
| **Home writes** | `useHomeWrites` (#2416): the queue, the confirmed home, the chosen radius | - | - | **called once, above every user**, and passed to radius, home and the read |
| Local radius (inside Home) | 107-110, 351-374 | 775-852, door 854 | 85/5/9 | reads and writes `settings`; writes the drive-time postcode |
| Your sub-regions | 88 (`subRegionsStacked`) | 860-865 | - | own component; gives `stacked` to the `Modal` |
| Drive times | 136-145, 191-197, 254-261, 422-460, 546-554 | 868-907; spinner 568-589; result 592-620 | 123/19/10 | reads and writes `settings`; swaps the whole view |
| Emails | 114-124, 380-410 | 911-948 | 73/10/5 | self-contained apart from the seed |
| Danger zone | 151-161, 470-540 | 957-1038 | 128/12/7 | `deleting` also gates close (493) and Back (504) |
| Frame | 90-92, 493, 504 | header 1066-1078, `Modal` 1046-1086 | - | - |

### 2.2 Registration

| cluster | state and handlers | JSX | leaves |
|---|---|---|---|
| Shared step, error, loading | 56, 59, 60 | - | stays |
| Turnstile, two copies | 74-79, 84-86 | 373-385, 587-599 | 32/6/4 |
| Registration form | 57-58, 72-73, 129-166 | 286-421 | 152/9/16 |
| Check email, resend | 70, 96-100, 168-181 | 426-456 | 48/3/2 |
| Verify link | 63-67, 103-127 | 461-478 | 44/4/3 |
| Password | 68-69, 183-207 | 483-529 | 68/5/4 |
| Waitlist | 80-81, 209-223 | 569-627 | 63/3/4 |
| Home and sub-regions | 27-38, 89-93, 229-270 | 534-565 | 62/8/2 |
| Welcome | 274-280 (effect) | 632-635 | stays |

Links between them: `email` is read by check-email and copied into the waitlist on a 403 (155). `error` and `loading` are one pair shared by all steps, each handler clearing them. `setupToken` goes from verify to password.

## 3. Order and focus hazards

### 3.1 Settings

1. **One `Modal`, three views (556-564).** Spinner, result and body must stay `<Modal>` returned by the same component at the same position. A view component may hold only the *children*. If it held the `Modal`, the dialog would remount, lose its recorded opener and re-run its focus effects. Keep the three keys (575, 601, 1066). The prototype kept the same dialog node across a refresh (tested).
2. **State must stay above the body.** Refresh unmounts the whole body. Typed postcode, lookup result, radius, an open delete region and its typed password survive only because their state is in the parent. Moving that state into a section component would lose it. Hooks are called in the parent; sections are drawn from their results. Already lost today: the password eye, and `SubRegionSettingsSection`, which refetches.
3. **The landing effect is a parent layout effect (202).** It runs after all sections have committed and their refs are set. In a section it would run too early. `UserSettingsModal.test.jsx:988` pins the timing.
4. **Passive effect order today:** callback ref 96, focus field 248, minute tick 254, read 263, marketing refocus 405, `useBackLayer` 504 (its own two). `Modal`'s effects, as a child's, run before all of them.
   The prototype moves marketing refocus and the read ahead of the focus field. By reading this is safe: on mount only the ref, tick, read and Back effects do anything, the read starts after the ref is set, and refocus and focus-field can never fire in one commit. The PR needs a slot table.
5. **`stacked`** withholds Escape and sets `inert` while the sub-region sheet or guide is over the dialog (91, 1054, 1062). Escape also stands down in the spinner, which has no `onClose`.
6. **Back** is one registration for all three views, `block` during refresh or delete (504). It must not move into a view or section.
7. **Phone rotation:** the body wrapper div is always there (1080), so crossing 639px does not remount the sub-region draft. Keep it.
8. **Late answers:** save and recalculation report from their own continuations after a close (330). `lookupSeq` (134) drops superseded locations. `marketingSavingRef` (124) protects a save from a late read. Each moves whole.
9. **Lazy chunk:** `utils/settingsModalChunk.js` is the only importer; `SettingsDialogHost.jsx:11` declares the `lazy()`, and `useSettingsDialog` and `ShellMastMenu` warm it. New files must be imported only from the settings chunk. Keep the path and default export: `settingsModalChunkEdges.test.js` mocks the path.
10. **Personal data:** read by a direct `GET /api/user/settings`, never cached or stored. The consent box is seeded only from that read, never from `AuthContext` (111).

### 3.2 Registration

1. **`AuthGate` renders two `<RegisterPage>` branches with no key** (`App.jsx:112`, `126`) and relies on type and position to keep `step`. The component must stay mounted from verify to Welcome, so state stays in it or in hooks it calls.
2. **Effect order:** cooldown 96, verify 121, Welcome 274. The prototype keeps it by call order.
3. **`verifiedRef` (67)** guards the StrictMode double verify. It moves with `handleVerify`, whose late failure must not overwrite the password step.
4. **Turnstile:** the `key` (`reg-N`, `wait-N`) is what makes a new widget after a failure. A changed key or position spends a token or shows a stale one. The two widgets are never mounted together. `loadFailed` is not reset by a retry.
5. **Autofill:** ids `reg-email`, `reg-username`, `sp-password`, `sp-confirm` and their `autoComplete` values (295, 319, 496, 508) must not change, and each step stays one `<form>` with its submit inside. Fields must not remount while a request is out.
6. **HOME** autofocus is honoured only with a fine pointer, inside `PostcodeCapture`. Back from sub-regions already remounts it. `subEditedRef` keeps the reader's edits across that.
7. **`setupToken`** is React state only: never storage, never the address (62).
8. **Welcome** clears the address and ends in `finishRegistration` after 2 s; its cleanup must survive.
9. **Lazy chunk:** `AuthPages.jsx` is one chunk and is **precached for offline sign-in** (`vite.config.js:70`). New files must stay in its static closure, with no new `lazy()`.

No focus is moved on any registration step change today; that is existing behaviour, to be kept.

### 3.3 Both files

1. **Dependency lists across a hook boundary.** Once a setter or ref arrives as an argument, `exhaustive-deps` asks for it, and one unstable entry
   runs a request again. In review, a changing dependency on `handleVerify` sent the verify request twice with all 95 registration tests green.
   Pass raw setters one by one and list them one by one: never a hook's result object, and never a closure made each render.
2. **One write queue.** A second `useHomeWrites` call makes a second queue, and an old home can land last again (4 tests catch it). No step changes that hook.
3. **Call order in settings:** landing, the `settings` state, `useHomeWrites`, drive times, radius, home, the read, the focus field. Drive times come
   first because radius and home both write its postcode; `settings` sits above them all because home sets it and the read sets home's postcode.
4. **Rule 15, as it applies here.** Every `cond && <X>` stays beside the same host element as today, and no new component returns `null` for itself.
   `HomeLocationSection` tests `lookupResult`, the failed save, `shownError` and `canLocate`; `DangerZoneSection` tests `deleteOpen`; `RegisterForm` and
   `WaitlistStep` test `turnstileLoadFailed`; `SetPasswordStep` tests `verifiedUsername`; `RegisterPage` tests `step`. S4 and S7 each need a browser scroll
   check at 390px, scrolled to the end. One commit is not proof of safety: W10 in the shell plan was one commit and moved the page.
5. **Every PR that adds a hook carries a slot table** (rule 3).

## 4. Tests

| | direct suites | tests |
|---|---|---|
| Settings | `UserSettingsModal` 128, `MarketingEmails` 14, `SubRegions` 13, `EscapeAndPhone` 12, `GuideSettings` 8, `AppearanceSetting` 7, `backDialogsSettings` 6, `DriveStamp` 2, `LazyEntrySettings` 2 | about 192 `it` calls |
| Registration | `RegisterPage` 49, `SubRegions` 17, `Branches` 12, `Home` 11 | 89 |

`App.test.jsx:1690` covers registration through the real gate. E2E: `e2e/smoke/back.spec.js` drives Settings; I found no E2E of the registration steps.

**Coverage** (direct suites, after the bug fixes): USM 99.7% lines, 93.7% branches; RP 100%.

**Below the 90% branch floor once split:** the drive-time handler (63%), the radius handler (87%) and the radius control (89%). Every other range is at 92% or more.

**The floor of 95% lines / 90% branches is per file, so splitting exposes these.** From the direct suites alone the prototype fell short in: `LocalRadiusControl` (50% lines, 79% branches), `useLocalRadius` (75% branches), `useDriveTimeRefresh` (81%), `ProfileSection` (83%), `useMarketingConsent` (83%). Each step must close its own gap first.

**Tests that read source text**
- `fieldClass.test.jsx:269-296` requires `ROLE_LABELS`, five `text-danger`, two `bg-ok`, the delete error's class and `btn-danger` **in `USM`'s own text**. Three tests fail after the split.
- **Decided:** the scans are widened in the PR that creates each folder, not before, because reading a folder that does not exist fails.
  - Each ban (raw colours, `outline-none` and `outline-hidden`) runs per file over a directory listing, so new files join by themselves.
  - The positive counts run over `USM` plus the folder, thresholds unchanged, and the listing is asserted non-empty.
  - `utils/settingsLanding.js` is scanned too, as it will hold class strings.
  - One mutation per guard, made in a **moved** file, turns it red.
- **Two guards would go quiet instead of failing:** `fieldClass.test.jsx:232` and `formFieldFocusRules.test.js:435` name `RP` and `USM` only. Same treatment. Do not put
  registration steps in `components/auth/`: `fieldClass` pins that folder's exact list.
- `controlsStandard`, `buttonFocusRules`, `qualityDirectives` and `formFieldFocusRules` scans stayed green on the prototype.

**Mocks to respect:** `context/AuthContext.jsx`, `api/settingsApi`, `api/accountApi`, `api/authApi`, `api/subRegionApi.js`, `GuideContext.jsx`. Import the same modules.

## 5. Candidate steps

One PR each. "Leaves" is lines / statements / complexity before replacement calls. Settings files go in `components/settings/`, registration in `components/register/`, hooks in `hooks/`.

### 5.1 Settings

| step | what moves | to | leaves | risk | pin first |
|---|---|---|---|---|---|
| S1 | Profile, header, spinner and result children; focus landing and its helpers (they share `viewRef`) | `ProfileSection`, `SettingsHeader`, `RefreshViews`, `useFocusLanding`, `utils/settingsLanding.js` | 77/4/5 | medium | the same dialog node across a refresh; the widened scans |
| S3 | Emails | `useMarketingConsent`, `EmailsSection` | 73/10/5 | low | a second press; a late read during a save (needs a `StrictMode` render) |
| S4 | Danger zone | `useAccountDeletion`, `DangerZoneSection`, `DeleteAccountRegion` | 128/12/7 | medium | the open region and typed password survive a refresh |
| S5 | Local radius | `useLocalRadius`, `LocalRadiusControl` | about 85/5/9 | medium | no home; an answer with no place name; an answer with a stamp; the control with `radius={null}` |
| S6 | Drive times and minute clock | `useDriveTimeRefresh`, `useMinuteClock`, `DriveTimesSection` | about 94/19/10 | medium | refresh 400; by a hook test, an answer with no home |
| S7 | Home location | `useHomeLocation`, `HomeLocationSection`, `PostcodeField`, `HomeLookupResult` | about 157/15/19 | **highest** | a save with no place name; a key other than Enter |
| S8 | The read, the body, and one hook for the home record | `useSettingsRead`, `useHomeRecord`, `SettingsBody` | about 52/6/3 | medium | seeds; one settings read per opening |

- S5 comes before S7 because the home section draws the radius control and a home save clears its error. Until S6 the drive-time state stays in
  the parent and S5 takes its setter.
- **S8's `useHomeRecord`** owns everything that reads or writes the one server record: `settings`, `useHomeWrites`, drive times, radius, home, the read
  and the focus field. Landing, emails and deletion stay as visible calls in the component. A linted outline measured 72 / 15 / 12 for the component
  and 26 lines for the hook. If the real one goes over 80 lines, keep that one row rather than hide unrelated calls in a hook.
- `useHomeLocation` measures about 75 lines. If it reaches 78, split lookup and locate from the save.
- File length is forecast to clear at S5, statements at S6, the other two at S8. **No row clears at S4**, though it is still a safe place to pause.

### 5.2 Registration

To be surveyed again before it starts. The shape:

| step | what moves | to | risk | pin first |
|---|---|---|---|---|
| R2 | Turnstile state, and the waitlist as its first user | `useTurnstileSlot`, `useWaitlistForm`, `WaitlistStep`, `utils/registerSteps.js` | low | a failed submit makes a new widget; a 403 carries the email over; the widened scans |
| R3 | Registration form | `useRegisterForm`, `RegisterForm`, `RegisterIdentityFields`, `RegisterConsents` | medium | ids, `autoComplete`, `aria-disabled`, and field nodes kept through a failure |
| R4 | Verify and password | `useVerifyLink`, `useSetPassword`, `VerifyStep`, `SetPasswordStep` | medium | one verify request when the parent re-renders with a new `onBackToLogin`; the username field inside the form |
| R5 | Resend; home and sub-regions logic | `useResendCooldown`, `useRegisterSubRegions`, `CheckEmailStep` | low | - |

- R2 comes before R3 because the form's 403 opens the waitlist. R5 keeps the two sub-region and home JSX blocks in the parent.
- A browser check with a real password manager is worth having after R3 and R4: jsdom cannot show it.

**Bundles** (prototype build): Settings chunk 26.2 to 31.7 KB raw (7.8 to 9.1 gzip), auth chunk 23.9 to 27.4 KB (6.2 to 7.0 gzip), mostly prop types and hook objects. `check:entry` passed. jscpd ran at 0.39% of lines against a 0.5% ceiling.

## 6. Churn and open work

- Last 90 days: USM 23 commits, RP 8. The last to touch either was the Fell restyle on 2026-12-16; before it, RP was last changed on 2026-10-27.
- `ui-controls-plan.md` names both only as screenshot subjects (386). `code-quality-plan.md:450` says `UserSettingsModal` "waits for the second hotspot run"; the owner's 2026-12-23 order in the MapView plan supersedes that.
- Docs to move with the code: `platform.md:8` and `:10` (which names `useHomeWrites`), `plan-tab.md:93` and `195`, `map-tab.md:125`.

## 7. Bugs noticed (each its own PR, not part of a split)

"Reproduced" means a jsdom test against the unmodified component with mocked APIs. Server halves are by reading.

1. **Tabbing onto the radius slider saves 22 miles.** Reproduced. The Tab key's `keyup` lands on the slider and commits (822), so "never chosen" becomes "chose 22", which the comments at 104 and 226 say must not happen. Pro and Admin readers with a home.
2. **A radius change during a home save sends the old home after the new one** (351-359). Reproduced for the request order. By reading, `UserSettingsService.saveHome` then stores the old home and clears the drive times.
3. **Move home and back, and Refresh stays disabled.** Reproduced. Save A to B to A in one opening: the server has cleared the drive times, but the client still thinks A was measured (141, 550). Reopening Settings fixes it.
4. **A failed home save says nothing** (337). Reproduced. `PostcodeCapture` says "Couldn't save. Try again."
5. **The Drive times "What does this do?" link is drawn in the Emails section** (947). Reproduced.
6. **The waitlist email field has no label and no `autoComplete`** (577), only a placeholder. Reproduced.
7. **The set-password form has no username field** (483). Reproduced as absent. By reading, a password manager may save the new password without a username; not tried in a browser.
8. **A double press on Resend sends two emails' worth of requests** (168): the cooldown starts only after the answer. Reproduced.

By reading only: a tap on the slider can fire both `touchend` and an emulated `mouseup` (820-821), so two saves; and registration buttons use `disabled` while busy, which drops focus in a browser, the problem `busyButton.js` was written for.

**A split preserves the fixed behaviour.** 1 to 5 are fixed in #2416; 6, 8 and the dropped focus on `fix/register-form-gaps`; 7 on
`feat/verify-email-username`. The double save on a tap was not found in a browser.

## 8. Not checked

- **No browser run.** Focus, `inert`, autofill, Turnstile and phone rotation are by reading or jsdom.
- E2E smoke, the full Vitest suite, mutation tests and the changed-lines check were not run on the prototype.
- The prototype followed the final shape, not each intermediate step, so per-step counts are sums from today's code.

## 9. Phase log

Measured counts after each step (that plan's rule 13). Function counts are lines / statements / complexity of the main function.

| step | branch | PR | date | file counted | function | notes |
|---|---|---|---|---|---|---|
| S1 | `refactor/settings-views` | #2422 | 2026-12-23 | `USM` 790 → 730 | 737 / 85 / 75 → 684 / 82 / 70 | It took 53 / 3 / 5 off the function, against 77 / 4 / 5 in §5.1. That column is before replacement calls, so expect later steps to come out short too. No suppression row changed. `useFocusLanding` sits where the `focusRequest` state was, and any hook that takes `setFocusRequest` must come after it. The source scans read `src/test/settingsSources.js`: add each new hook or util there; files in `components/settings/` join by themselves. |
| S3 | `refactor/settings-emails` | #2425 | 2026-12-23 | `USM` 730 → 673 | 684 / 82 / 70 → 626 / 74 / 66 | It took 58 / 8 / 4 off the function, against 73 / 10 / 5 in §5.1. `hooks/useMarketingConsent.js` has two hooks, not one: `useMarketingConsent` above the settings read (the read lists its setter and ref) and `useMarketingRefocus` where the effect was, so the passive order of §3.1 (4) is unchanged. Its second-press guard is defence in depth: a real press is stopped by the disabled element in the browser, though a dispatched click still reaches `onChange`. No suppression row changed. |
| S4 | `refactor/settings-danger-zone` | #TBD | 2026-12-23 | `USM` 673 → 546 | 626 / 74 / 66 → 505 / 64 / 59 | It took 121 / 10 / 7 off the function, against 128 / 12 / 7 in §5.1. `useAccountDeletion` is called right after `useFocusLanding` (it takes `setFocusRequest`); its ids are now made after the refresh ids, which changes only their generated values. The two components take the hook's result whole. No suppression row changed; as §5.1 said, none clears here. |
