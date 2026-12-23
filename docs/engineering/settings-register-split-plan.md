# Splitting `UserSettingsModal.jsx` and `RegisterPage.jsx`

**Status: planned, not started (2026-12-23).** These are the last two of the four over-length files that follow
`shell-app-split-plan.md`. Both splits are **behaviour-preserving**, and every step follows that plan's §4 rules (pins first, a hook
keeps its slot, a drawn block keeps its mount condition in the parent, one PR per step).

Surveyed at `a5c5cebcf`; line numbers are from there. `USM` = `frontend/src/components/UserSettingsModal.jsx`, `RP` =
`frontend/src/components/RegisterPage.jsx`. Counts are lines / statements / complexity with the repo's ESLint config.

**Order:** the settings bugs (§7, 1 to 5) first, then S0 to S8, then R0 to R5. The two files share nothing, so either series can run
beside the map work. S and R sizes are measured again after the bug fixes.

**In short**
- **Both files can clear all four of their suppression rows.** I built both splits as throwaway prototypes and linted them. Every new file is clean too.
- Prototype behaviour: 539 of 542 related tests pass. The 3 failures are source-text pins in `fieldClass.test.jsx`, which stop matching once the JSX leaves `USM` (§4). S0 settles them.
- Nine small PRs for settings, six for registration. Neither has MapView-style obstacles: no early return above hooks and no render-phase ref or state writes.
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

## 2. Clusters

### 2.1 Settings

"Leaves" is the cluster's share of the main function or file, before the calls that replace it.

| cluster | state, refs, handlers | JSX | leaves | reads / gives |
|---|---|---|---|---|
| Read on opening | 85, 95-96, 100, 216-243, 263-267 | loading/failed 631, 1040 | 26/5/0 | **seeds five clusters**: settings, marketing, postcode, radius, drive-time postcode |
| Focus landing | 186-189, 202-214; `LANDING_TARGET` 67, `isFocusOrphaned` 74 | `viewRef` in all three views | 20/3/0 | gives `setFocusRequest` to save, refresh, dismiss, delete |
| Appearance | none here | 630 | - | own component, outside the fetch branches |
| Profile | 545 | 636-649 | 20/1/4 | reads `settings` |
| Home location | 99-101, 125-135, 190, 269-342, 462, 543 | 664-769 | 157/15/19 | writes `settings`; **reads `radius`, `radiusChosen`** in the save (324); reports `onHomeSaved` |
| Local radius (inside Home) | 107-110, 351-374 | 775-852, door 854 | 85/5/9 | reads and writes `settings`; its save sends the stored home |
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

**Rule 15.** Keep each step's `step === ...` test, and the two `!loadFailed` tests, in the drawing parent. My prototype folded the last pair into a child; the real step should not (lines allow it).
For settings, conditions inside a section travel with that section. All removals happen in one commit and the only layout effect runs after them, so I see no risk; not measured in a browser.

## 4. Tests

| | direct suites | tests |
|---|---|---|
| Settings | `UserSettingsModal` 128, `MarketingEmails` 14, `SubRegions` 13, `EscapeAndPhone` 12, `GuideSettings` 8, `AppearanceSetting` 7, `backDialogsSettings` 6, `DriveStamp` 2, `LazyEntrySettings` 2 | about 192 `it` calls |
| Registration | `RegisterPage` 49, `SubRegions` 17, `Branches` 12, `Home` 11 | 89 |

`App.test.jsx:1690` covers registration through the real gate. E2E: `e2e/smoke/back.spec.js` drives Settings; I found no E2E of the registration steps.

**Coverage** (related suites only): USM 97.9% lines, 92.2% branches (200/217); 93.1% with the App suites. RP 100% branches (123/123).

**Thin branches in USM:** the slider (817, 821, 822 never run; 352, 364, 366), refresh with no home echo (430-431), refresh 400 (441), non-Enter key (463), second marketing press (381), late read during a marketing save (223), save with no place name (327).

**The floor of 95% lines / 90% branches is per file, so splitting exposes these.** From the direct suites alone the prototype fell short in: `LocalRadiusControl` (50% lines, 79% branches), `useLocalRadius` (75% branches), `useDriveTimeRefresh` (81%), `ProfileSection` (83%), `useMarketingConsent` (83%). Each step must close its own gap first.

**Tests that read source text**
- `fieldClass.test.jsx:269-296` requires `ROLE_LABELS`, five `text-danger`, two `bg-ok`, the delete error's class and `btn-danger` **in `USM`'s own text**. Three tests fail after the split.
- **Decided:** S0 makes one test edit, so these scan `USM` plus `components/settings/*.jsx`. The rule they enforce stays the same; only
  where they look widens. Keeping the pinned text in `USM` would mean leaving that JSX in place.
- **Two guards go quiet instead of failing:** `fieldClass.test.jsx:232` (raw colours) and `formFieldFocusRules.test.js:435` (outline utilities) name `RP` and `USM` only, so moved JSX escapes them. S0 and R0 extend them to the new folders. Do not put registration steps in `components/auth/`: `fieldClass` pins that folder's exact list.
- `controlsStandard`, `buttonFocusRules`, `qualityDirectives` and `formFieldFocusRules` scans stayed green on the prototype.

**Mocks to respect:** `api/settingsApi`, `api/accountApi`, `api/authApi`, `api/subRegionApi.js`, `GuideContext.jsx`. Import the same modules.

## 5. Candidate steps

One PR each. "Leaves" is lines / statements / complexity before replacement calls. Settings files go in `components/settings/`, registration in `components/register/`, hooks in `hooks/`.

### 5.1 Settings

| step | what moves | to | leaves | risk | pin first |
|---|---|---|---|---|---|
| S0 | Tests only: the pins below, and the source guards | tests | - | low | the `fieldClass` edit in §4 |
| S1 | Profile, header, spinner and result children | `ProfileSection`, `SettingsHeader`, `RefreshViews` | 57/1/5 | low | dialog node identical across a refresh |
| S2 | Focus landing and its two helpers | `useFocusLanding`, `utils/settingsLanding.js` | 20/3/0 | medium | already pinned (906-1230) |
| S3 | Emails | `useMarketingConsent`, `EmailsSection` | 73/10/5 | low | late read during a save; second press |
| S4 | Danger zone | `useAccountDeletion`, `DangerZoneSection`, `DeleteAccountRegion` | 128/12/7 | medium | open region and password survive a refresh |
| S5 | Local radius | `useLocalRadius`, `LocalRadiusControl` | 85/5/9 | medium | the whole commit path, which is untested |
| S6 | Drive times and minute clock | `useDriveTimeRefresh`, `useMinuteClock`, `DriveTimesSection` | about 94/19/10 | medium | refresh 400; no home echo |
| S7 | Home location | `useHomeLocation`, `HomeLocationSection`, `PostcodeField`, `HomeLookupResult` | 157/15/19 | **highest** | radius sent as null when never chosen; both orders of save and locate (pinned) |
| S8 | The read, body, and one composing hook | `useSettingsRead`, `useSettingsSections`, `SettingsBody` | about 52/6/3 | medium | seeds and effect-order slot table |

- Rows clear at about: file length S4-S5, statements S6, complexity and function length S8. These are forecasts from the counts.
- S5 before S7, because the home save needs the radius.
- S8 needs `useSettingsSections`. Without that hook the function measured 107 lines, still over; with it, 81, then 74 once the result view takes the drive-time object whole.
- Biggest prototype units: `useHomeLocation` 72 lines, `LocalRadiusControl` 67, `DeleteAccountRegion` 64. All pass, but `useHomeLocation` has little headroom.
- **Early stop:** after S4. The self-contained sections are out and the coupled home, radius and drive-time code is untouched.

### 5.2 Registration

| step | what moves | to | leaves | risk | pin first |
|---|---|---|---|---|---|
| R0 | Tests only: source guards, autofill attributes, widget `key` behaviour | tests | - | low | - |
| R1 | Turnstile state, used twice | `useTurnstileSlot` | about 6/6/0 | low | a failed submit makes a new widget |
| R2 | Waitlist | `useWaitlistForm`, `WaitlistStep` | 63/3/4 | low | 403 carries the email over |
| R3 | Registration form | `useRegisterForm`, `RegisterForm`, `RegisterIdentityFields`, `RegisterConsents` | 152/9/16 | medium | ids, `autoComplete`, field nodes kept through a failure |
| R4 | Verify and password | `useVerifyLink`, `useSetPassword`, `VerifyStep`, `SetPasswordStep` | 112/9/7 | medium | double verify (pinned) |
| R5 | Resend; home and sub-regions logic | `useResendCooldown`, `useRegisterSubRegions`, `CheckEmailStep` | about 100/11/4 | low | - |

- `STEPS` moves to `utils/registerSteps.js` with R2. R2 comes before R3 because the form's 403 opens the waitlist.
- R5 keeps the two sub-region and home JSX blocks in the parent.
- Rows clear at about: file length R2-R3, statements R2, complexity R4-R5, function length R5 (forecasts).
- A browser check with a real password manager is worth having after R3 and R4: jsdom cannot show it.

**Bundles** (prototype build): Settings chunk 26.2 to 31.7 KB raw (7.8 to 9.1 gzip), auth chunk 23.9 to 27.4 KB (6.2 to 7.0 gzip), mostly prop types and hook objects. `check:entry` passed. jscpd ran at 0.39% of lines against a 0.5% ceiling.

## 6. Churn and open work

- Last 90 days: USM 23 commits, RP 8. The last to touch either was the Fell restyle on 2026-12-16; before it, RP was last changed on 2026-10-27.
- No open PR touches either file (#2413, #2410, #2355, #1855 checked over REST), and no fetched unmerged branch does.
- `ui-controls-plan.md` names both only as screenshot subjects (386). `code-quality-plan.md:450` says `UserSettingsModal` "waits for the second hotspot run"; the owner's 2026-12-23 order in the MapView plan supersedes that.
- Docs to move with the code: `platform.md:8`, `plan-tab.md:93` and `195`, `map-tab.md:125`.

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

A split must preserve all of these. 1 to 5 are being fixed first, on `fix/settings-home-saves`; 6 to 8 come before R0. None is mixed into a step.

## 8. Not checked

- **No browser run.** Focus, `inert`, autofill, Turnstile and phone rotation are by reading or jsdom.
- E2E smoke, the full Vitest suite, mutation tests and the changed-lines check were not run on the prototype.
- The prototype followed the final shape, not each intermediate step, so per-step counts are sums from today's code.
