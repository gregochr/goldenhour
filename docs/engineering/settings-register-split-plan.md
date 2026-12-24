# Splitting `UserSettingsModal.jsx` and `RegisterPage.jsx`

**Status: settings steps S1 to S8 are built, and registration steps R2 to R5 (2026-12-23). Landed steps are in §9.** These are the last two of the four over-length files that follow
`shell-app-split-plan.md`. Both splits are **behaviour-preserving**, and every step follows that plan's §4 rules (pins first, a hook
keeps its slot, a drawn block keeps its mount condition in the parent, one PR per step).

**One departure from those rules:** rule 2 says a test that reads source text is honoured by keeping that text in place. Here that would block
the split, so the scans in §4 are widened to the new folders instead. Each PR body that does so says it.

Surveyed at `a5c5cebcf`, then amended after a review against #2416 (settings bug fixes) and #2419. **Settings line numbers are from
`a5c5cebcf` and have moved**: go by the names. `USM` = `frontend/src/components/UserSettingsModal.jsx`, `RP` =
`frontend/src/components/RegisterPage.jsx`. Counts are lines / statements / complexity with the repo's ESLint config.

**Order:** the bug fixes both series waited for have merged (#2416, #2419, #2423). The registration parts (§2.2, §3.2, §4.1, §5.2) were surveyed again at
`a1fb08fe1`, after all three. The two files share nothing, so the series can run beside each other and beside the map work.

**In short**
- **Both files are forecast to clear all four of their suppression rows.** Registration was prototyped again on today's code, step by step. The Settings
  prototype predates the bug fixes, so its figures are a forecast.
- Prototype behaviour: 539 of 542 related tests pass. The 3 failures are source-text pins in `fieldClass.test.jsx`, which stop matching once the JSX leaves `USM` (§4). S1 settles them.
- Seven PRs for settings, four for registration. Neither file has MapView-style obstacles: no early return above hooks, no render-phase ref or state writes.
- Eight bugs found (§7). The worst: tabbing onto the radius slider saves a radius the reader never chose.

## 1. Measured size

| | file (max 500) | main function (80 / 40 / 15) | suppression rows |
|---|---|---|---|
| `USM` (1,130 physical) | 776 | 725 / 84 / 73 (line 80) | 4 (`eslint-suppressions.json:218`) |
| `RP` at `a1fb08fe1` | 584 | 549 / 48 / 59 | 4 |
| **`USM` prototype** | **96** | **74 / 15 / 12** | **0** |
| **`RP` prototype** | **99** | **75 / 13 / 13** | **0** |

No other function in either file breaches a limit. Largest today: `handleRefresh` 27/19/10 (USM:422), `handleRegister` 33/23/12 (RP:134).
Inline disables: USM none; RP one, `jsx-a11y/no-autofocus` (583), which moves to `HomeStep` in R5.

After the bug fixes, measured in review: `USM` 790 file lines, main function 737 / 85 / 75 (#2416).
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

Line numbers are from `a1fb08fe1`. "Leaves" is not given per cluster: §5.2 has the measured size after each step.

| cluster | state, refs, handlers | JSX | reads / gives |
|---|---|---|---|
| Shared `step`, `email`, `error`, `loading` | 57, 59-61 | - | stays in the parent; every handler clears `error` first |
| Registration form | `username` 58; marketing, terms 77-78; Turnstile 79-84; patterns 135-138; `handleRegister` 140-174; `registerHeld` 207 | 303-441 | reads `email`, `inviteToken`; a 403 fills and opens the waitlist (163-165) |
| Waitlist | 85-86; its own Turnstile 89-91; `waitlistHeld` 208; submit 226-241 | 607-673 | filled by the form's 403 |
| Check email, resend | 74-75; effect 101-105; `handleResend` 176-194 | 444-479 | reads `email`; uses `resending`, **not** `loading` |
| Verify link | `setupToken` 64, `verifiedUsername` 67, `verifiedRef` 71; `handleVerify` 108-125; effect 127-133 | 482-501 | gives `setupToken` and `verifiedUsername` to the password step |
| Password | 72-73; `checks`, `allPassed` 196-204; submit 210-224 | 504-569 | reads `setupToken`; calls `completeRegistration` |
| Home and sub-regions | 26-41; 94-98; 247-288 | 572-604 | calls `suppressPostcodePrompt`; its `subError` and `subBusy` are its own |
| Welcome | effect 292-298 | 676-681 | stays; calls `finishRegistration` |

**Every hook call, in order:** `useAuth` 56; `step` 57, `username` 58, `email` 59, `error` 60, `loading` 61, `setupToken` 64, `verifiedUsername` 67, `verifiedRef` 71,
`password` 72, `confirmPassword` 73, `resendCooldown` 74, `resending` 75, `marketingOptIn` 77, `termsAccepted` 78, `turnstileToken` 79, `turnstileResetKey` 80,
`turnstileLoadFailed` 84, `waitlistEmail` 85, `waitlistSubmitted` 86, the three waitlist Turnstile states 89-91, `subState` 94, `subSelected` 95, `subEditedRef` 96, `subError` 97, `subBusy` 98;
then cooldown effect 101 `[resendCooldown]`, `handleVerify` 108 (`useCallback`, `[]`), verify effect 127 `[verifyToken, handleVerify]`, Welcome effect 292 `[step, finishRegistration]`.
All three effects are passive. There is no `useId`, no layout effect, no `useMemo` and no early return.

## 3. Order and focus hazards

### 3.1 Settings

1. **One `Modal`, three views (556-564).** Spinner, result and body must stay `<Modal>` returned by the same component at the same position. A view component may hold only the *children*. If it held the `Modal`, the dialog would remount, lose its recorded opener and re-run its focus effects. Keep the three keys (575, 601, 1066). The prototype kept the same dialog node across a refresh (tested).
2. **State must stay above the body.** Refresh unmounts the whole body. Typed postcode, lookup result, radius, an open delete region and its typed password survive only because their state is in the parent. Moving that state into a section component would lose it. Hooks are called in the parent; sections are drawn from their results. Already lost today: the password eye, and `SubRegionSettingsSection`, which refetches.
3. **The landing effect is a parent layout effect (202).** It runs after all sections have committed and their refs are set. In a section it would run too early. `UserSettingsModal.test.jsx:988` pins the timing.
4. **Passive effect order** (after S8): the callback ref and the read (`useSettingsRead`), focus field (`useHomeRecord`), minute tick, marketing refocus, `useBackLayer` (its own two). `Modal`'s effects, as a child's, run before all of them.
   Before the split it was callback ref, focus field, tick, read, refocus, Back. The read and the focus field swapping cannot be seen: on mount only the ref, read, tick and Back effects do anything, the read starts after the ref is set, and refocus and focus-field can never fire in one commit.
5. **`stacked`** withholds Escape and sets `inert` while the sub-region sheet or guide is over the dialog (91, 1054, 1062). Escape also stands down in the spinner, which has no `onClose`.
6. **Back** is one registration for all three views, `block` during refresh or delete (504). It must not move into a view or section.
7. **Phone rotation:** the body wrapper div is always there (1080), so crossing 639px does not remount the sub-region draft. Keep it.
8. **Late answers:** save and recalculation report from their own continuations after a close (330). `lookupSeq` (134) drops superseded locations. `marketingSavingRef` (124) protects a save from a late read. Each moves whole.
9. **Lazy chunk:** `utils/settingsModalChunk.js` is the only importer; `SettingsDialogHost.jsx:11` declares the `lazy()`, and `useSettingsDialog` and `ShellMastMenu` warm it. New files must be imported only from the settings chunk. Keep the path and default export: `settingsModalChunkEdges.test.js` mocks the path.
10. **Personal data:** read by a direct `GET /api/user/settings`, never cached or stored. The consent box is seeded only from that read, never from `AuthContext` (111).

### 3.2 Registration

1. **`AuthGate` renders two `<RegisterPage>` branches with no key** (`App.jsx:112`, `126`) and relies on type and position to keep `step`. The page must stay mounted from verify to Welcome, so state stays in it or in hooks it calls, never in a step component.
2. **Effect order: cooldown, verify, Welcome.** R4 calls `useVerifyLink` below the cooldown effect. R5 puts `useResendCooldown` in that effect's place, above `useVerifyLink`. The Welcome effect stays last.
3. **Call order (a wrong one crashes the page).** `step`, `email`, `error` and `loading` first, because the two held flags read `error` and `loading`. Then the waitlist before the form, which takes the waitlist's `open`. Then the verify link before the password, which takes `setupToken`.
4. **`handleVerify` must keep stable dependencies.** Its list goes from `[]` to `[setStep, setError, setLoading]`. Pass those raw setters, and nothing made during a render.
   Checked: with `onBackToLogin` added to that list, all 100 registration tests still pass and the link is verified again on a parent re-render.
5. **`verifiedRef`** moves with `handleVerify`. In StrictMode the second verify is refused, and that refusal must not overwrite the password step.
6. **`setupToken` and `verifiedUsername`** are React state only: never storage, never the address.
7. **Turnstile.** The `key` (`reg-N`, `wait-N`) makes a new widget after a failure. A changed key or position spends a token or shows a stale one. The two widgets are never mounted together. `loadFailed` is not reset by a retry.
8. **The held flags (#2419).** `held = loading || (error && !token)`, worked out on every render from the shared `error` and that form's own token. It is used in three places: the handler's guard, `disabled`, and `aria-disabled`.
   Keep the three together, and keep `disabled` as it is: `!termsAccepted || (!held && !token)` on the form, `!held && !token` on the waitlist, `!loading && !allPassed` on the password.
9. **Focus (#2419).** The pressed button and the fields must be the same DOM nodes before, during and after a request. No `key` that depends on `loading`, and no swapping one component for another while busy. The fields use `readOnly`, and the tick boxes use `aria-disabled` with a refusal inside `onChange`.
10. **Resend (#2419)** has its own `resending` flag. Do not fold it into `loading`. Its accessible name stays steady during the countdown.
11. **Autofill.** Ids and `autoComplete` values must not change on `reg-email`, `reg-username`, `waitlist-email`, `sp-password` and `sp-confirm`. Each step stays one `<form>` with its submit inside.
    The hidden username (#2423) stays inside the password `<form>`, before the password fields, and is drawn only when there is a name.
12. **HOME** autofocus is honoured only with a fine pointer, inside `PostcodeCapture`. Back from sub-regions remounts it today. `PostcodeCapture` holds its buttons until the promise from `onSaved` or `onSkip` settles, so both must go on returning it. `subEditedRef` keeps the reader's choices across Back.
13. **Welcome** clears the address and ends in `finishRegistration` after 2 s; its cleanup must survive.
14. **Lazy chunk:** `AuthPages.jsx` is one chunk and is **precached for offline sign-in**. New files stay in its static closure, with no new `lazy()`.
15. **Conditions.** `RegisterPage` keeps every `step ===` test, and `subRegions.state &&` beside the sub-region one. `error`, `loadFailed`, `!termsAccepted`, `submitted` and `verifiedUsername` stay inside the step beside the same host element as today. No new component returns `null` for itself.

No focus is moved on any registration step change today; that is existing behaviour, to be kept.

### 3.3 Both files

1. **Dependency lists across a hook boundary.** Once a setter or ref arrives as an argument, `exhaustive-deps` asks for it, and one unstable entry
   runs a request again. In review, a changing dependency on `handleVerify` sent the verify request twice with every registration test green.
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
| Registration | see §4.1 | 100 |

`App.test.jsx:1690` covers registration through the real gate. E2E: `e2e/smoke/back.spec.js` drives Settings.

**Coverage** (direct suites, after the bug fixes): USM 99.7% lines, 93.7% branches.

**Below the 90% branch floor once split:** the drive-time handler (63%), the radius handler (87%) and the radius control (89%). Every other range is at 92% or more.

**The floor of 95% lines / 90% branches is per file, so splitting exposes these.** From the direct suites alone the prototype fell short in: `LocalRadiusControl` (50% lines, 79% branches), `useLocalRadius` (75% branches), `useDriveTimeRefresh` (81%), `ProfileSection` (83%), `useMarketingConsent` (83%). Each step must close its own gap first.

**Tests that read source text**
- `fieldClass.test.jsx:269-296` requires `ROLE_LABELS`, five `text-danger`, two `bg-ok`, the delete error's class and `btn-danger` **in `USM`'s own text**. Three tests fail after the split.
- **Decided:** the scans are widened in the PR that creates each folder, not before, because reading a folder that does not exist fails.
  - Each ban (raw colours, `outline-none` and `outline-hidden`) runs per file over a directory listing, so new files join by themselves.
  - The positive counts run over `USM` plus the folder, thresholds unchanged, and the listing is asserted non-empty.
  - `utils/settingsLanding.js` is scanned too, as it will hold class strings.
  - One mutation per guard, made in a **moved** file, turns it red.
- **One guard would go quiet instead of failing** for each file: `formFieldFocusRules.test.js` names `USM` and `RP` only. Settings is done (S1); registration is in §4.1.
- `controlsStandard`, `buttonFocusRules`, `qualityDirectives` and `formFieldFocusRules` scans stayed green on the prototype.

**Mocks to respect (Settings):** `context/AuthContext.jsx`, `api/settingsApi`, `api/accountApi`, `api/authApi`, `api/subRegionApi.js`, `GuideContext.jsx`. Import the same modules.

### 4.1 Registration, surveyed again at `a1fb08fe1`

**Direct suites:** `RegisterPage` 49, `Branches` 23, `SubRegions` 17, `Home` 11: **100 tests**, about 6 seconds. `App.test.jsx:1690` covers registration through the real gate. I found no E2E of the registration steps.

**Coverage from those suites alone:** 100% of lines and branches in `RP` and in all 18 new files. No coverage gap to close first. Rule 6 still asks for a test file per new file.

**Tests that read source text.** Two would go quiet instead of failing, because they name `RP` only:
- `fieldClass.test.jsx:233`: raw red, green and amber, muted hint ink, placeholder colours.
- `formFieldFocusRules.test.js:437`: per-file outline utilities.

**The least change, in R2:** a new `src/test/registerSources.js` copied from `settingsSources.js`. It exports `REGISTER_FOLDER` (a listing of `components/register/`, so new files join by themselves) and `REGISTER_SOURCES` (`RP`, the folder, and the hooks and util, listed by hand).
- In both guards replace the one `'../components/RegisterPage.jsx'` entry with `...REGISTER_SOURCES`, and assert that the folder is not empty.
- Prove each guard with one mutation in a **moved** file.
- R3, R4 and R5 only add their new hooks to that list.
- This changes one existing line in each of the two tests, the departure from rule 2 that the plan already records. Say so in R2's body.

There are no positive counts over `RP`'s text, so nothing like the three `USM` failures happens here. Do not put steps in `components/auth/`: `fieldClass.test.jsx:253` pins that folder's exact list.

The other `fieldClass` tests render the page and read the DOM; they passed. So did `formFieldFocusRules`, `controlsStandard`, `buttonFocusRules`, `qualityDirectives` and `App.test.jsx` on the final prototype: 833 tests in 37 files, none edited.

**Mocks to respect:** `api/authApi.js`, `api/settingsApi.js`, `api/subRegionApi.js`, and `window.turnstile`. Import the same modules.

**Missing pins.** Each passes on today's code. For the first five, breaking the behaviour left all 100 current tests green and turned the pin red.

| pin | the break it catches | step |
|---|---|---|
| waitlist: step, field and button are the same nodes, and the field keeps focus, through a refusal | the step remounts when `loading` changes | R2 |
| registration form: same for the form, both fields, both ticks and the button | the fields remount when `loading` changes | R3 |
| one verify request when the parent re-renders with a new `onBackToLogin` | an unstable dependency on `handleVerify` | R4 |
| password: same for the form, the hidden username, both fields and the button | the step remounts when `loading` changes | R4 |
| Resend: same button, still focused, once the cooldown starts | the step remounts when the count changes | R5 |
| `autoComplete` on `reg-email`, `reg-username`, `sp-password`, `sp-confirm` (found by search: only the waitlist field and the hidden username are pinned) | a value lost in the move | R3, R4 |

Already pinned, so no new test: a new widget after a refusal (both forms), the 403 carrying the address over, the double verify, the hidden username inside the form.

Clearing the waitlist's token on a 403 (164) has no effect a test can see, because it is always empty then. Move it anyway and add no test.

## 5. Candidate steps

One PR each. In §5.1 "leaves" is lines / statements / complexity before replacement calls; §5.2 gives measured sizes with them. Settings files go in `components/settings/`, registration in `components/register/`, hooks in `hooks/`.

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
- File length is forecast to clear at S5, statements at S7 (first forecast for S6; 46 remained, see §9), the other two at S8. **No row clears at S4**, though it is still a safe place to pause.

### 5.2 Registration

Four PRs, in this order. Sizes are **measured on a prototype after each step**, call sites included. All 100 registration tests passed at every step.

| step | what moves | to | file after | function after | risk | pin first |
|---|---|---|---|---|---|---|
| today | | | 584 | 549 / 48 / 59 | | |
| R2 | Turnstile state (both copies), the waitlist | `useTurnstileSlot`, `useWaitlistForm`, `WaitlistStep`, `registerPropTypes.js`, `utils/registerSteps.js` | 497 | 459 / 40 / 50 | low | the waitlist pin; the widened scans |
| R3 | Registration form | `useRegisterForm`, `RegisterForm`, `RegisterIdentityFields`, `RegisterConsents` | 343 | 305 / 31 / 27 | medium | the form pin; `autoComplete` |
| R4 | Verify and password | `useVerifyLink`, `useSetPassword`, `VerifyStep`, `SetPasswordStep` | 226 | 186 / 23 / 18 | medium | one verify request; the password pin; `autoComplete` |
| R5 | Resend; home and sub-regions, **JSX included** | `useResendCooldown`, `useRegisterSubRegions`, `CheckEmailStep`, `HomeStep`, `SubRegionsStep` | **99** | **75 / 13 / 13** | low | the Resend pin |

- **Suppression rows.** `max-lines` and `max-statements` go at R2, `complexity` and `max-lines-per-function` at R5.
  R2 has 3 lines and no statements to spare, so its rows may only clear at R3. Prune whatever has cleared and do not squeeze the code to get there.
- **R5 has 5 lines to spare.** With the home and sub-region blocks left in the parent it is 97 lines and the last row stays. If the real one lands over 80, look at the call sites first; do not hide unrelated hook calls in one hook.
- **Order.** R2 comes before R3 because the form's 403 opens the waitlist. R3 and R4 do not depend on each other. R5 is last because of the effect order (§3.2 item 2).
- **R5 could be two PRs.** After Resend alone the file is 174 and the function 134 / 20 / 13. Both halves are low risk, so it stays one.
- **Largest new units:** `WaitlistStep` 70 lines, `SetPasswordStep` 62, `RegisterForm` 55, `RegisterIdentityFields` 50, `useRegisterForm` 47. All 18 new files lint clean.
- **The two Turnstile blocks stay written out**, one in each form. A shared component would take their conditions away from the form element. `jscpd` did not flag the pair (0.39% overall, ceiling 0.5%).
- **`email` stays in the parent**: the form, check-email and the waitlist's 403 all use it.
- **Hook results** may be passed whole to a step, never into a dependency list (§3.3).
- **Disables:** one, `jsx-a11y/no-autofocus`, which moves with its comment to `HomeStep` in R5. None added.
- **Docs:** `platform.md:6` names `RegisterPage` for the postcode step. It stays true, and `HomeStep` can be added in R5.
- **Browser checks** at desktop and 390px in every step: press the button from the keyboard, let the request fail, and see that focus stays. After R3 and R4, a real password manager as well.

**Bundle, registration** (prototype build): the auth chunk goes from 25.0 to 30.6 KB raw (6.4 to 7.6 KB gzip). `check:entry` passed.

**Bundle, Settings** (prototype build): the Settings chunk 26.2 to 31.7 KB raw (7.8 to 9.1 gzip), mostly prop types and hook objects. `check:entry` passed. jscpd ran at 0.39% of lines against a 0.5% ceiling.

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
6. ~~The waitlist email field has no label and no `autoComplete`.~~ Fixed in #2419.
7. ~~The set-password form has no username field.~~ Fixed in #2423. Still not tried with a real password manager.
8. ~~A double press on Resend sends two requests.~~ Fixed in #2419, with the focus dropped by `disabled` buttons.
9. ~~A late duplicate verify frees the held password button.~~ Fixed after R5: `useVerifyLink` leaves `loading` alone for the failure it ignores. A separate busy state for the password step would have been the larger change. Only seen under `StrictMode`.
10. ~~"Request a new verification email" only opens sign-in.~~ Fixed after R5: the expired-link step asks for the address (`register/RequestLinkForm`) and calls `POST /api/auth/resend-verification`, which needs no Turnstile token.
11. ~~Settings: a home save that lands wipes the result and Save row of a newer lookup, while the field text stays.~~ Fixed (`fix/settings-newer-lookup`, #2450).
12. ~~`UserSettingsModal.test.jsx`'s "where focus goes..." tests fail on some shuffle seeds, on `main` too.~~ Fixed: the "last calculated" test faked `setTimeout`, which left jsdom's animation frames stopped (`test/settings-focus-shuffle`, #2456).
13. **Open, server side, by reading.** `resend-verification` answers 200 for an unknown or already verified address, but 429 only for an account that is pending, after three sends in fifteen minutes. So the API can be made to tell whether an address has an unfinished registration. The new form shows the same sentence for both, which does not close the API. Closing it is a backend change.
14. ~~A new link pasted into the same tab on `/verify` does nothing.~~ Fixed (#2460): `useAuthLinkTokens` listens for the fragment changing there, and `useVerifyLink` shows only the newest link's answer, keeping every success so that a link pasted again is not spent twice. The identical link pasted again does nothing, even after a dropped connection (a reload, then pasting it, works). The same silence is still true of `/reset` and of an invitation link, by reading.
15. ~~After a failed verify, focus is on `body` and nothing is announced.~~ Fixed (#2460): focus moves to the heading, which the refusal describes. Not tried with a screen reader.
16. **Open, rare, by reading.** A password save refused while a second link is pending shows "Verification failed" with the password's error until the second answers.
17. **Open.** After a successful verify, focus is on `body` and nothing is announced.

By reading only: a tap on the slider can fire both `touchend` and an emulated `mouseup` (820-821), so two saves.

**A split preserves the fixed behaviour.** 1 to 5 are fixed in #2416, 6 to 8 as noted. The double save on a tap was not found in a browser.

Also seen, and harmless by reading: the Welcome's `replaceState({}, …)` (`RP:294`) does not copy `history.state`, which `CLAUDE.md` asks of every `replaceState`. By reading, no dialog is open at that point.

**Decided:** 9 and 10 were fixed together in one PR after R5, once `VerifyStep` and `useVerifyLink` existed.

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
| R2 | `refactor/register-waitlist` | #2433 | 2026-12-23 | `RP` 584 → 497 | 549 / 48 / 59 → 461 / 40 / 50 | `max-lines` and `max-statements` cleared and were pruned. `useWaitlistForm` is called right after `loading`, ahead of the form's state, so R3's form hook can take its `open` (§3.2 item 3); `useTurnstileSlot` sits where the form's three Turnstile states were. The source scans read `src/test/registerSources.js`: add each new hook or util there; files in `components/register/` join by themselves. `utils/registerSteps.js` holds `STEPS` and `SUB_REGIONS_KICKER`. |
| R3 | `refactor/register-form` | #2434 | 2026-12-23 | `RP` 497 → 343 | 461 / 40 / 50 → 307 / 31 / 27 | `useRegisterForm` takes the page's `email`, `error`, `loading`, `inviteToken`, three raw setters and `waitlist.open`, so it is called right after `useWaitlistForm`. It holds the form's own `useTurnstileSlot`. `email` stays in the page. No suppression row changed: `complexity` and `max-lines-per-function` wait for R5. A test that draws a step with a Turnstile slot uses `src/test/turnstileSlotFixture.js`. |
| R4 | `refactor/register-verify` | #2442 | 2026-12-23 | `RP` 343 → 228 | 307 / 31 / 27 → 190 / 23 / 18 | `useVerifyLink` is called where `handleVerify` was, below the cooldown effect, so the effect order of §3.2 item 2 holds; its verify now lists `setStep`, `setError` and `setLoading`. `useSetPassword` follows it and takes `setupToken` and `completeRegistration`. §7 item 9 moved as it was. No suppression row changed. A registration hook test can take its setter spies and submit from `src/test/registerHookFixtures.js`. |
| R5 | `refactor/register-steps` | #2444 | 2026-12-23 | `RP` 228 → 93 | 190 / 23 / 18 → 68 / 13 / 13 | `complexity` and `max-lines-per-function` cleared and were pruned: the page has no suppression left. `useResendCooldown` sits above `useVerifyLink`, so its effect runs first; `useRegisterSubRegions` and `useWelcome` come last, keeping the Welcome effect last. `useWelcome` and `WelcomeStep` are beyond the step's row in §5.2. The one `no-autofocus` disable moved to `HomeStep`. §7 items 9 and 10 are next. |
| S4 | `refactor/settings-danger-zone` | #2431 | 2026-12-23 | `USM` 673 → 546 | 626 / 74 / 66 → 505 / 64 / 59 | It took 121 / 10 / 7 off the function, against 128 / 12 / 7 in §5.1. `useAccountDeletion` is called right after `useFocusLanding` (it takes `setFocusRequest`). The two components take the hook's result whole. No suppression row changed; as §5.1 said, none clears here. |
| S5 | `refactor/settings-radius` | #2435 | 2026-12-23 | `USM` 546 → 473 | 505 / 64 / 59 → 432 / 61 / 51 | It took 73 / 3 / 8 off the function, against about 85 / 5 / 9 in §5.1. `useLocalRadius` is called after the refresh ids and above the read (it takes `setSettings`, `homeWrites` and `setDriveTimesPostcode`). The file is under its limit, as forecast: the `max-lines` suppression for the dialog is pruned. `handleRadiusCommit` moved verbatim. |
| S6 | `refactor/settings-drive` | #2437 | 2026-12-23 | `USM` 473 → 394 | 432 / 61 / 51 → 352 / 46 / 41 | It took 80 / 15 / 10 off the function, against about 94 / 19 / 10 in §5.1. ⚠️ Statements did **not** clear as §5.1 forecast (46, limit 40), so no suppression row changed. `useDriveTimeRefresh` is called after `useAccountDeletion` and above `useLocalRadius`, so ids keep their order; `useMinuteClock` is called where the tick effect stood, so effects keep theirs. |
| S7 | `refactor/settings-home` | #2447 | 2026-12-23 | `USM` 394 → 233 | 352 / 46 / 41 → 193 / 33 / 20 | It took 159 / 13 / 21 off the function, against about 157 / 15 / 19 in §5.1. `useHomeLocation` (74 lines, so not split further) is called after `useLocalRadius` and above the read, and `useGeolocationPostcode` is now called inside it; neither has an effect or an id. Statements clear here, not at S6, and that suppression is pruned; the function's length and complexity rows remain for S8. |
| S8 | `refactor/settings-shell` | #2454 | 2026-12-23 | `USM` 233 → 123 | 193 / 33 / 20 → 96 / 20 / 12 | `useSettingsRead` (35 lines), `useHomeRecord` (31) and `SettingsBody` (79). The function stays over 80 lines, against 72 in §5.1's outline, so its `max-lines-per-function` row is kept, as §5.1 says; the complexity row is pruned, and with it the dead row for the deleted `LocationFourDaySheet.test.jsx`. The hook order moved: the read, the queue and the home hooks are now called from `useHomeRecord`. The read's effect now runs before the focus-field and clock effects; that cannot be seen, because the focus effect returns early at mount (still loading) and the read always awaits before it writes state. |
