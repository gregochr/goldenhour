# SonarCloud backlog: plan to clear it and turn `main` green

**Status: plan, 2026-12-25. Nothing has been changed yet.** Surveyed at `ec1ab62`, against the SonarCloud analysis of that
commit. Line numbers are that commit's. No code and no SonarCloud setting was touched to write this.

## 1. In short

- **Eleven findings hold the gate red, not 819.** One is a one-word fix. Ten are false positives that only the owner can
  mark. Do both and the next analysis of `main` should be green (§3).
- **Waiting for a release will not help.** "New code" has never reset, and will not, because SonarCloud is never told
  our version (§3).
- **819 findings are open.** By this plan, 529 are fixed in code, 119 are marked by the owner, and 171 go away if the owner
  agrees to stop scanning the design mock-ups (§5).
- **No finding is a bug a user of the app meets today.** The nearest is nine emails that do not state their language.
  One finding is a real security weakness: the release workflow runs third-party code that is not pinned (§2).
- **The shell change has a trap that could delete database backups.** I proved it, and the current tests do not catch it (§6).
- **The Java backend is not scanned at all.** A green badge will say nothing about it (§9, decision 7).
- **Size:** 16 PRs for the findings, then 4 or 5 for duplication. Up to five can be built at once. They merge one at a time.

| Where | Findings |
|---|---:|
| `scripts/` | 380 |
| `docs/design` mock-ups | 170 |
| Frontend app | 118 |
| Website (`landing/`) | 50 |
| Other docs (33 in one page, 1 in a second mock-up folder) | 34 |
| Backend (HTML, SQL and one script; no Java) | 26 |
| Frontend tests | 13 |
| `.github/` | 13 |
| Frontend tooling (`frontend/scripts`, `frontend/Dockerfile`) | 11 |
| Root `Dockerfile` | 4 |
| **Total** | **819** |

By type: 555 code smells, 145 "bugs", 119 "vulnerabilities". Those are Sonar's labels, not my verdicts.

## 2. The findings that are real faults

### 2a. A bug a user could meet

**Emails do not state their language** (`Web:S5254`, 9 files in `backend/src/main/resources/templates/`). Someone whose
screen reader is set to, say, French opens our password-reset email. The reader may speak the English text with French
pronunciation. Small, real, and a one-attribute fix (`lang="en-GB"`).

I found no other. In particular, the 41 "unhandled promise" findings in the app lose no error today: I read every
call, and each callee handles its own failure or only sets state.

### 2b. Security problems

1. **The release workflow runs unpinned third-party code** (`githubactions:S7637`, 5 places). This one matters.
   `deploy.yml` lines 25, 44, 60 and 112, and `dependabot-auto-merge.yml` line 82, name actions by a tag such as `@v1`. A tag
   can be moved. *Scenario:* someone takes over `appleboy/ssh-action` and moves `v1`. Our next release runs their code on the
   self-hosted production runner, with the deploy SSH key and the smoke-test password. The Docker actions would get the
   token that publishes our images. Fix: pin each to a full commit SHA. See the Dependabot warning in batch W1.
2. **The nginx containers' main process runs as root** (`docker:S6471`, `frontend/Dockerfile` and `landing/Dockerfile`).
   *Scenario:* a flaw in nginx itself would give an attacker root inside the container. Low risk, worth doing, but it can break
   serving if done carelessly. It gets its own PR and is the owner's decision.
3. **CI installs two tools loosely** (`S6505`, `S8543`, `S8541`, 6 findings). `npx playwright` and `pip install diff-cover`
   may run install scripts or fetch something unlocked. CI only, low risk, cheap to fix.

Not a problem today, but a bad pattern: the root `Dockerfile` has `ENV SOME_KEY=${SOME_KEY}` three times (3 blockers). No `ARG`
is declared, so the value is empty and nothing leaks. The file is unused. Delete it.

### 2c. A real fault in a test

`frontend/src/test/askPlan.test.js:145` says `expect(card).toBeUndefined;` with no brackets, so it checks nothing. It is also
**wrong**: I added the brackets in a scratch copy and the test failed, because the card does exist. Adding `()` is therefore
not the fix. The test must state what is true: the card is there, and its leave time is `null`.

## 3. What turns the gate green

The gate judges **new code only**. It fails on two conditions: new reliability is C, and new security is C. Maintainability,
duplication on new code (0.7%) and hotspots (none) already pass. The overall ratings are not part of the gate.

101 findings count as new: 1 bug, 10 vulnerabilities, 90 smells. Smells affect only maintainability, which passes. So
these eleven are the whole problem:

| Finding | Where | What to do |
|---|---|---|
| `S9383` | `frontend/src/components/map/useWindowControl.js:155` | Fix in code (batch G1): write `void` in front |
| `S8707` × 4 | `scripts/far-cloud-p1/drift.py` 99, 646, 690, 691 | Owner marks as false positive |
| `S8707` × 3 | `scripts/far-cloud-p1/latedown.py` 1109, 1160, 1162 | Owner marks |
| `S8707` × 2 | `scripts/quality/checkstyle_budget.py` 69, 113 | Owner marks |
| `S8707` × 1 | `scripts/quality/ratchet_sum.py` 42 | Owner marks |

**Order:** the owner marks the ten (list A in §7), G1 merges, and the next analysis of `main` should pass. The two halves can
happen in either order; the gate needs both.

**What "since the previous version" means here.** Normally a release resets the new-code period. Ours never has. SonarCloud
resets when the project *version* it is given changes, and automatic analysis is given none: all 114 analyses say "not
provided". So the period starts at the very first analysis, 10 November 2026, and stays there. The releases since then
did nothing to it.

- Red will not clear by itself.
- Green will not be handed to us by a release either. It must be earned, and then it holds.
- Setting a version, or a 30-day window, would also turn the gate green by forgetting the ten. That hides them.
  I recommend leaving the setting alone (decision 4).

**How it can go red again.** A line that is edited or moved becomes new, and brings its old finding with it. Anyone who moves
one of the 40 other un-voided promise calls in the app into a new file turns the gate red. That is why F1–F3 should land before the
debt plans start moving files, and why the MapView steps must write `void` as they go. They already do.

## 4. Every rule, with a verdict

Verdicts: **Fault** = real. **Clarity** = correct today, still worth fixing. **False** = Sonar is wrong here.
Batch names are in §6. "Owner" means the marking list in §7. X1 is the mock-up exclusion.

| Rule | Count | Where | Verdict and evidence | Goes to |
|---|---:|---|---|---|
| `shell:S7688` use `[[` | 327 | scripts 317, frontend scripts 8, backend script 2 | **Clarity.** I found no line that misbehaves with `[`. `release.sh` has none: it already uses `[[` | S1–S4 |
| `javascript:S7773` `Number.parseFloat` etc. | 65 | app 53, mock-ups 12 | **Clarity.** Same functions. `isNaN` differs for text, but every use here gets a number | G1, F1–F3, X1 |
| `S8707` path from the command line | 54 | scripts 51, `.github/scripts` 2, `frontend/scripts` 1 | **False.** See below | Owner |
| `javascript:S9383` promise not handled | 49 | app 41, mock-ups 8 | **Clarity.** No error is lost today. `void` says it is deliberate, and the repo already uses it | G1, F1–F3, MapView, X1 |
| `Web:S6843` table roles | 40 | `landing/how-its-built.html` 114–124 | **False.** The CSS turns this table into blocks on a phone, which removes its table meaning. The roles put it back. Removing them harms screen-reader users | Owner |
| `Web:S5725` script integrity | 34 | mock-ups | **False.** All 34 tags already have `integrity=` (checked by script) | X1 |
| `javascript:S7767` `\|0` | 34 | mock-ups | **Clarity**, in files nobody ships | X1 |
| `Web:S6848` click on a `div` | 33 | `docs/pipeline-reference.html` | **Fault**, internal page only: a keyboard user cannot open a section | D1 |
| `S8786` slow pattern | 28 | app 4, tests 8, mock-ups 15, Python 1 | **Clarity.** I timed three app patterns: 60,000 characters take about 2 s. The inputs are an admin's own typing or our own labels, so nobody meets it | F1, F3, T1, P1, X1 |
| `Web:InputWithoutLabelCheck` | 19 | mock-ups | True, but nobody uses these pages | X1 |
| `javascript:S2871` sort without a comparer | 13 | app 12, `frontend/scripts` 1 | **Clarity.** All sort ISO dates, `HH:MM`, ids or names, where the default order is right | F3 |
| `Web:S6853` label | 13 | mock-ups | True, unused pages | X1 |
| `javascript:S3923` same branches | 12 | mock-ups | True, unused pages | X1 |
| `Web:S5254` no `lang` | 11 | emails 9, test fixtures 2 | Emails: **Fault** (§2a). Fixtures: **False**, they are captured pages | E1, Owner |
| `plsql:DeleteOrUpdateWithoutWhere` | 9 | migrations | **False.** Each means to touch every row (reasons in §7) | Owner |
| `javascript:S6959` `reduce` with no start | 8 | app 1, mock-ups 7 | **Clarity.** The app one is guarded by a length check | F1, X1 |
| `javascript:S6544` | 8 | mock-ups | Unused pages | X1 |
| `jssecurity:S5696` "DOM XSS" | 7 | mock-ups | **False** in effect. The page writes its own fixed button text, and is opened by hand from disk | X1 |
| `Web:S6845` `tabindex` | 6 | website | **False.** It lets a keyboard user scroll a wide table. It is the recommended pattern | Owner |
| `githubactions:S7637` unpinned action | 5 | workflows | **Fault** (§2b) | W1 |
| `docker:S6471` root user | 3 | three Dockerfiles | **Fault**, low (§2b). The root one is deleted | N1, D2 |
| `docker:S6472` secret in `ENV` | 3 | root `Dockerfile` | Bad pattern, nothing leaks, unused file | D2 |
| `javascript:S6825` hidden but focusable | 3 | canvases in `AuroraFieldThumb`, `MapHeatLayer`, `WindowFirstHeatStrip` | **False.** A canvas with no `tabindex` cannot take focus | Owner |
| `python:S1764` + `pythonbugs:S2583` | 3 + 2 | `far-cloud-p1/size.py` 581, 586, 620 | **Clarity.** `x != x` is the "not a number" test and works. `math.isnan` says so | P1 |
| `S4790` weak hash | 4 | `landing/Dockerfile` 2, a shell test 2 | **Clarity.** MD5 names a cached file and compares two files. Neither is security | D2, S1 |
| `githubactions:S6505`, `S8543`, `S8541` | 2 each | `ci.yml`, `a11y.yml` | **Fault**, low (§2b) | W1 |
| `javascript:S2068` password in code | 2 | `e2e/smoke/fixture.js`, `p4a-map-frames/measure.mjs` | **False**: made-up test accounts; the public default local password. The second is easy to read from the environment | Owner, P1 |
| `css:S4656` repeated property | 2 | `landing/home.css:75`, mock-up 1 | **Clarity.** The first value is dead. In a browser at three widths the layout is right | D2, X1 |
| `javascript:S7727` | 2 | `comingUpOutside`, `schedulerView` | **Clarity** | F1, F3 |
| `javascript:S2699` test with no assert | 2 | `AppAuroraOnlyTab.test`, `shared/Modal.test` | **Clarity.** Weak, not empty: the lookup fails if the element is missing. Add a real check | T1 |
| `javascript:S2970` | 1 | `askPlan.test.js:145` | **Fault** (§2c) | T1 |
| `python:S1244` compare floats | 2 | `size.py`, `stats.py` | **Clarity** | P1 |
| `Web:DoctypePresence`, `PageWithoutTitle` | 2 + 1 | captured pages in backend tests | **False.** The parser test needs the page as it was served | Owner |
| `python:S3516` | 1 | `md_sample.py` | **Clarity.** Always returns 0; harmless | P1 |
| `javascript:S3403` | 1 | `tideAdmin.js:30` | **Clarity.** The check is deliberate and tested; the comment's type is too narrow. Widen the type, keep the check | F1 |
| `javascript:S7737` | 1 | `windowFirstCards.js:734` | **Clarity** | F3 |
| `javascript:S6861` | 1 | `askConversationHarness.jsx:45` | **Clarity** | T1 |
| `javascript:S905` | 1 | mock-up | Unused page | X1 |
| `secrets:S8215` | 1 | `V10__create_app_user.sql` | **Known and harmless.** The default local admin password. The owner changed it on the live site | Owner |

**Why the 54 path findings are false.** The rule fires when a script opens a file named on its command line. That is what these
scripts are for. The person running one already has the same rights as the script, and no web request reaches them. In CI
the paths are fixed in the workflow. Phase 1B of `code-quality-plan.md` reached the same verdict (#2065). Locking them to one
folder would break the output folders and the tests' temporary ones. To be fair to the rule: it is aimed at scripts an AI
agent may be tricked into running with a hostile path. That concern is real in general, but these scripts add nothing an
agent with a shell could not already do.

## 5. Mock-ups and duplication

### 5a. The mock-ups: exclude them (owner's decision)

171 findings: 170 in `docs/design`, 1 in `docs/engineering/design`.

| Option | Cost | Result |
|---|---|---|
| **Exclude** (recommended) | Two paths in `.sonarcloud.properties` | They stop being measured |
| Fix | About 170 edits in old pages nobody runs, and no tests | Alters the record of what was designed |
| Delete | Breaks about 290 references. Many code comments cite these files as the specification | Loses the record |

**What the exclusion hides, plainly:** 171 findings, including 7 blockers, 56 labelled bugs and 41 labelled
vulnerabilities; 25,003 duplicated lines; and **anything put in those two folders in future**. If a mock-up is ever served to
users, or a real script is put there, Sonar will not see it. CodeQL ignores `docs/**` already, so nothing else will either.
No test, build or page uses these files now.

It is not needed for the gate. If the owner says no, the honest alternative is to leave the 171 open, not to edit the record.

### 5b. Where the 39,475 duplicated lines are (6.5%)

| Where | Lines | Matters? |
|---|---:|---|
| `docs/design` | 25,003 | No. Each mock-up is a near copy of the last |
| Frontend tests | 13,644 | **Some.** About 4% of the test code. Map tests are nearly half (6,425) |
| Frontend app | 318 | **Yes, a little.** Six real pairs, below |
| Scripts (mostly two export SQL files) | 292 | No. Each is the record of a separate experiment |
| Migrations | 111 | No, and they cannot be edited |
| Cost-query SQL in docs | 107 | No |

With the mock-ups excluded the figure becomes about **2.6%** (14,472 of 564,273 lines). Do **not** exclude the tests: that
duplication is a real cost each time a screen changes.

**App pairs worth sharing:** the `Stat` tile (`TideStatsPanel`, `LocationTidesSection`); arrow keys on tabs (`RunsViewTabs`,
`SchedulerTabs`); the closing behaviour of a drop-down (`MastheadToday`, `WindowFirstLensDisclosure`); making the page behind a
prompt inert (`PostcodePromptOverlay`, `SubRegionSignInPrompt`); the segmented control (`WindowSpotSheet`,
`WindowFirstLensBar`); one shared prop type (`WindowComingUpEntry`, `WindowComingUpEntryParts`).

**Leave alone:** the Operations list data and badges, and the cost-table rows. They look alike but change for different reasons.

**Tests:** one shared setup for the App and lazy-loading suites, one for the Ask-to-map suites, one for the MapView suites. Do it
**after** the MapView series ends, because that series is moving the code those tests cover. `vi.mock` calls must stay in each
test file, so not all of it can go.

## 6. The batches

One PR each. **No two touch the same file, apart from D2 and N1**, which both edit `landing/Dockerfile`; N1 goes second. I
checked this with a script: all 819 findings land in exactly one place. Each PR follows the normal rules: plan, a Sonnet build,
a changelog entry, green CI and a Codex 👍. UI batches get the adversarial review.

"Proof" always includes one more thing: SonarCloud's check on the PR reports no new finding.

| Batch | Findings | Files | Risk |
|---|---:|---:|---|
| **G1** gate | 2 | 1 | Very low |
| **W1** workflows | 11 | 4 + `dependabot.yml` | Medium: the release path |
| **S1** backup and rollback scripts | 53 | 4 | **High: can delete backups** |
| **S2** deploy scripts | 134 | 5 | **High: runs on every release** |
| **S3** production host scripts (**done**, PR #2626) | 57 | 4 | Medium: two have no test |
| **S4** CI and research scripts | 85 | 14 | Low |
| **F1** Operations screens | 55 | 22 | Low |
| **F2** reader screens and hooks | 17 | 14 | Low |
| **F3** sorting and helpers | 34 | 18 | Low |
| **T1** tests | 12 | 9 | Low |
| **E1** emails | 9 | 9 | Low |
| **D1** pipeline page | 33 | 1 | Very low |
| **D2** Dockerfile, website CSS | 7 | 3 | Low |
| **P1** research scripts | 10 | 5 | Low |
| **N1** nginx not root (owner) | 2 | 2 + compose, nginx config | Medium |
| **X1** exclude mock-ups (owner) | 171 | 1 | None at run time |
| MapView series | 8 | 1 | Carried by its own steps |
| Owner marks | 119 | – | §7 |
| **Total** | **819** | | |

### G1: the gate

`useWindowControl.js`. Put `void` before `document.fonts.ready.then(...)` at line 155, and use `Number.parseFloat`. The existing
tests cover it. Proof: the finding closes, and with list A marked, `main` goes green.

### S1–S4: `[` to `[[`

**Why it is safe in general.** I converted all 327 in a scratch copy and checked these points.

- **Which shell.** All 47 scripts say `bash` on the first line (39 `/bin/bash`, 8 `/usr/bin/env bash`). None says `sh`. The
  backup service runs its script directly, which honours that line. A search of the workflows, scripts and docs found nothing that
  runs one as `sh script.sh`, where `[[` would not exist.
- **Word splitting.** `[[` does not split or expand variables, so it is safer on the left. No script relies on splitting.
- **Patterns on the right.** `[[ $a = $b ]]` treats an unquoted `$b` as a pattern. Every variable on the right is quoted today.
  **Keep the quotes.** Every unquoted right side is a plain word such as `true` or `200`.
- **Old forms.** None uses `-a`, `-o`, `<` or `>` inside `[`.
- **Checks run.** `bash -n` passes on all. ShellCheck output is identical before and after. The full script test suite passes.

**⚠️ The trap, which all of that missed.** `[ "$x" -eq 5 ]` reads `$x` as a decimal number. `[[ "$x" -eq 5 ]]` reads it as
*arithmetic*. So `010` becomes 8, `08` is an error, a stray word becomes 0, and crafted text can even run a command. I ran
`pre-release-backup.sh` with 12 rollback points and `PRE_RELEASE_KEEP=08`:

| | Points kept |
|---|---|
| Before | 8, correct |
| After a plain conversion | **1. It deleted every older rollback point, and still exited 0** |

The default, `5`, is safe. The point is that the green test suite did not notice.

**The rule for every numeric test** (there are about 107 in the converted lines): know where the number comes from. If the
script counted it, or it is an exit code, convert it. If it comes from outside, first check that it is digits only, then
convert it with `10#`, as in `keep=$((10#$keep))`. The ones from outside that I found:

| Script | Value | Note |
|---|---|---|
| `pre-release-backup.sh` | `PRE_RELEASE_KEEP` | Digits are checked already. Add `10#` after the length check |
| `post-deploy-smoke.sh` | `SMOKE_RETRY_INTERVAL` | Digits are checked already. Add `10#` |
| `post-deploy-smoke.sh` | `maxage` from a header | Digits by the pattern used. Add `10#` |
| `auto-rollback.sh` | the two migration numbers | Digits by the pattern used. Add `10#` |
| `mvn-retry.sh` | `MVN_RETRY_ATTEMPTS` | **Not checked at all.** Add a digits check and `10#` |
| `prod-health.sh` | counts read from `apt` output | If the text does not match, the whole line comes through. Check for digits |

If a site cannot be shown to be safe, leave it as `[` and tell the owner. Do not guess.

**Files**

- **S1:** `pre-release-backup.sh`, `rollback.sh`, `record-deployed-images.sh`, `test/pre-release-backup.test.sh`. Also swap
  the two MD5 comparisons in the test for `cmp`. **Write the `08` and `010` tests first and see them fail on a plain
  conversion.** Add a stubbed-Docker test for `record-deployed-images.sh`, and for `rollback.sh` if none runs it whole.
- **S2:** `auto-rollback.sh`, `post-deploy-smoke.sh`, `test/auto-rollback.test.sh`, `test/deploy-yml.test.sh`,
  `test/extract-deploy-script.sh`. Well tested already. Add a test for `SMOKE_RETRY_INTERVAL=08`.
- **S3 (done, PR #2626):** `backup-postgres.sh`, `prod-health.sh` and `nginx-log-canary.sh` converted.
  `migrate-pgdata-path.sh` deleted (decision 8). New tests: `test/backup-postgres.test.sh` (written before the conversion) and
  `test/prod-health-apt.test.sh`. The tests found faults, fixed on the same branch: a part-written weekly copy, an
  incomplete dump accepted, hand-named files counted by the prune, and `HEALTH_TIMEOUT=08`. Review added: a failing weekly
  copy no longer stops pruning, dumps on disk are checked, one run at a time, leftover partials are removed. The host's backup script is
  copied by hand (root `README.md`).
- **S4:** `mvn-retry.sh`, `npm-audit.sh`, `prompt-regression-paths.sh`, `quality/ratchet_base.sh`,
  `far-cloud-p1/run_option_a.sh`, `frontend/scripts/e2e-smoke-backend.sh`, `frontend/scripts/e2e-smoke-nginx.sh`,
  `backend/scripts/generate-regression-fixture.sh`, and in `scripts/test/`: `run-all.sh`, `helpers.sh`,
  `prompt-regression-paths.test.sh`, `prompt-regression-workflow.test.sh`, `ratchet-base.test.sh`, `with-build-lock.test.sh`.
  Run `far-cloud-p1/tests` by hand: CI does not.

**`release.sh` is not touched.** It has no findings.

**Proof for each:** the diff changes only brackets, plus the listed `10#` lines; ShellCheck and `Script tests` are green in CI;
the new tests fail on the plain conversion and pass on the fix. The **real** proof is a release. So: ship S1–S3 in a quiet
release while the owner is at hand, not in a hurried fix, and check that the next nightly backup file appears.

### W1: workflows

`ci.yml`, `a11y.yml`, `deploy.yml`, `dependabot-auto-merge.yml`, `dependabot.yml`.

- Pin the five actions to a full commit SHA, with the version in a comment. Look the SHAs up at build time. For an
  annotated tag, use the commit (`refs/tags/v1^{}`), not the tag object.
- Read what `ssh-action` does when it runs. If it downloads its own program, pin that version too, or the pin is only half
  a fix. I did not check this.
- Pins go stale, so add `github-actions` to `dependabot.yml`. **⚠️ Not on its own:** `dependabot-auto-merge.yml` merges
  every minor and patch bump with no review. A hostile release would then reach the production runner by itself, which is the
  hole we are closing. In the same PR, stop auto-merge for action updates.
- Run the locked Playwright (`./node_modules/.bin/playwright`) instead of `npx`. Add `--only-binary :all:` to the two `pip`
  lines; I checked that every package has a ready-built file.
- Widen ShellCheck. Today it misses `scripts/quality`, `scripts/far-cloud-p1`, `frontend/scripts` and `backend/scripts`. They
  are clean now. `release-landing.sh` is also missed and has a few style notes; fix or explain those in the same PR.

Tests: `deploy-yml.test.sh`, the other script tests, and `landingEngineering.test.js`, which reads the CI file. **Proof:** CI runs
its own changes on the PR, but `deploy.yml` runs only at a release. The next release is the test, so the owner should watch it.

### F1–F3: the app

- **F1:** `DispositionBreakdown`, `HotTopicSimulation`, `ModelSelectionView`, `RewindView`, `SchedulerView`, `TravelDaysView`,
  `RegionForm`, `StartRunPanel`, `SkyEvalWeeklyModels`, `SkyEvalView`, `UserChangePicks`, `UserAddPanel`, `UserEditAccount`,
  `AuroraSimulateModal`, `DrivePointField`, `useJobRunCalls`, `useSchedulerDay`, `useLocationEditor`, `locationEdit`,
  `schedulerView`, `tideAdmin`, `travelDays`. The email pattern is written out twice; make one, and make it fast.
- **F2:** `AskConversation`, `PostcodeCapture`, `OutcomeRatingBlock`, `SubRegionSettingsSection`, `AuroraFieldThumb`,
  `useAskNights`, `useAuroraScores`, `useComingUpFeed`, `useForecastDetail`, `useViewlinePoll`, `useFitToFrame`,
  `useMapFilters`, `createEventSource`, `forecastApi`.
- **F3:** `AuroraForecastModal`, `WindowFirstMapPane`, `useForecasts`, `useSchedulerActions`, `askCamera`, `askNights`,
  `bigSeas`, `comingUpOutside`, `conversions`, `heatAreaLabel`, `hourlyComfort`, `mapEvents`, `schedulerEdit`, `scoreRamp`,
  `windowFirstCards`, `windowFirstSpots`, `windowFirstTopics`, `frontend/scripts/a11y-summary-lib.mjs`.

**How:** write `void` before a promise that is meant to run alone. Do not add an empty `.catch`: it would hide a future error.
For sorting, add one small comparer that orders exactly as today (`a < b ? -1 : a > b ? 1 : 0`). **Do not use
`localeCompare`**, which Sonar's own hint suggests: it can change the order. Rewrite a slow pattern only with a test that lists
what it must and must not accept, written against the old one first.

**Tests:** the existing suites, a unit test for the comparer (capitals, digits, accents, equal values), and the pattern lists.
**Proof:** the five frontend commands and the E2E smoke are green, with no snapshot or expectation changed.

### T1, E1, D1, D2, P1

- **T1:** `askPlan.test`, `AppAuroraOnlyTab.test`, `shared/Modal.test`, `askConversationHarness` (nine more files import it and
  must change with it), `askViewport`, `controlsStandard.scan`, `cssTestKit`, `nginxLogRedaction`, `unratedStylesheet`. Proof:
  break the product code in a scratch copy and see each repaired test fail. For the scanners, prove they still find the same
  things before and after.
- **E1:** add `lang="en-GB"` to the nine templates: `account-deleted`, `dormancy-warning`, `password-reset`,
  `password-reset-link`, `verification`, `verification-reminder`, `waitlist-invite`, `welcome` and `fragments/email-brand`. Add
  one test that renders each email and looks for it. No wording changes.
- **D1:** `docs/pipeline-reference.html`. Make the 33 clickable headings real buttons. Proof: open every section by keyboard.
- **D2:** delete the root `Dockerfile` (nothing uses it: the deploy builds the two others). In `landing/Dockerfile` use
  `sha256sum`, cut to the same length. In `landing/home.css:75` drop the dead `margin-top:auto`. Proof: the website image
  builds, its links load, and before and after screenshots match. No website wording changes.
- **P1:** `size.py`, `stats.py`, `replay_set.py`, `md_sample.py`, `p4a-map-frames/measure.mjs`. CI does not run these tests, so
  run both suites by hand (620 and 240 tests, all passing now). Re-run one recorded result and see the same numbers.

### N1 and X1: only if the owner agrees

- **N1:** run nginx as its own user in both images. It then needs a writable place for its pid and cache, and it may not be
  able to use a port below 1024. Check `docker-compose.yml`, both nginx configs, log permissions and the log canary. Prove
  it with the E2E smoke against the built image. **Alone in its release**, so a rollback is clean.
- **X1:** add `sonar.exclusions=docs/design/**,docs/engineering/design/**` to `.sonarcloud.properties`, with a comment saying
  what it hides. Proof: 171 findings close and none elsewhere.

### Duplication, later

One or two app PRs for the six pairs, and three for the test setups after MapView ends. Proof for the tests: the same number of
tests runs, and coverage does not fall.

## 7. For the owner to mark in SonarCloud (119)

Open each one, choose **False positive** (or **Accept**, where shown), and paste the reason. The filters make it quick:
search by rule, tick all, use Bulk Change. **Check the count matches before applying.**

**An applied migration must never be edited.** Its checksum would change and production would refuse to start. That is why
list B can only be marked.

**List A: do these ten first. They turn the gate green.** Rule `S8707`. Filter by "New code" and rule. Reason: *"Command-line
tool. The path comes from the person or workflow running it, who already has the same access."*

| File | Lines | Keys |
|---|---|---|
| `scripts/far-cloud-p1/drift.py` | 99, 646, 690, 691 | `AaKe8i4-LolQEWviHG01`, `…HG0z`, `…HG02`, `…HG00` |
| `scripts/far-cloud-p1/latedown.py` | 1109, 1160, 1162 | `AaJq2GH_4g4v9mwIdfUC`, `…fUB`, `…fUA` |
| `scripts/quality/checkstyle_budget.py` | 69, 113 | `AaJAW4r3jOxyXvnQyZn8`, `…Zn9` |
| `scripts/quality/ratchet_sum.py` | 42 | `AaJAW4wNjOxyXvnQyZn-` |

**List B: migrations (10).** All in `backend/src/main/resources/db/migration/`. The scope is deliberate in each.

| Migration | Line | Reason to paste |
|---|---:|---|
| `V10__create_app_user.sql` | 15 | Default local admin password. Changed on the live site. Mark **Accept** |
| `V28__add_config_type_to_model_selection.sql` | 7 | Empties the table, then fills it again in the same migration |
| `V47__location_id_fk_on_forecast_and_outcome.sql` | 9, 10 | Fills a new column on every row |
| `V130__reset_cloud_verification_for_coned_sampling.sql` | 19 | Clears every old measurement because the method changed |
| `V137__region_groupings_regain_statistical_weight.sql` | 158 | Clears a cache that the app builds again |
| `V196__retire_term_run_types.sql` | 28, 29 | Empties two test-tool tables before their run types are retired |
| `V219__ask_ready_answer_model.sql` | 11 | Stamps every existing row with the model used until then |
| `V220__drive_target_changed_at_and_drives_measured_at.sql` | 10 | Fills a new column on every row |

**List C: the rest (99).**

| Rule | Count | Where | Reason to paste |
|---|---:|---|---|
| `S8707` | 44 | 41 in 14 files under `scripts/`, `.github/scripts/zap_gate.py` 44 and 314, `frontend/scripts/generate-uk-land.mjs` 94 | As list A |
| `Web:S6843` | 40 | `landing/how-its-built.html` | The phone layout removes the table's meaning; these roles restore it for screen readers |
| `Web:S6845` | 6 | `landing/`: `acknowledgements` 35, `engineering` 119, `faq` 179, `privacy` 56, `guide/index` 51, `guide/finding-places` 60 | Lets a keyboard user scroll a wide table |
| `javascript:S6825` | 3 | `AuroraFieldThumb` 211, `MapHeatLayer` 659, `WindowFirstHeatStrip` 466 | A canvas with no `tabindex` cannot take focus |
| `Web:S5254`, `DoctypePresence`, `PageWithoutTitle` | 5 | `sightings-page.html` and `nlcnet-live-table-2026-07.html` under `backend/src/test/resources/` | A captured third-party page. The test needs it unchanged |
| `javascript:S2068` | 1 | `frontend/src/test/e2e/smoke/fixture.js` 56 | Made-up accounts in a throwaway test database |

Do **not** bulk-mark all of `Web:S5254` or `S2068`: some of each are fixed in code.

## 8. Overlap with other work

**The two debt plans.** `docs/frontend-debt-plan` and `docs/backend-debt-plan` were **not on GitHub** when I looked, so I have not
read them. This section is a guess from `frontend/eslint-suppressions.json`, the list of files known to be too big or complex.
Compare it with those plans before starting.

- **Backend:** almost no overlap is possible, as Sonar does not read our Java. Only the email templates and scripts could meet.
- **Frontend:** 28 of the files in F1–F3 are on that list.
  - F1: `AuroraSimulateModal`, `DispositionBreakdown`, `DrivePointField`, `HotTopicSimulation`, `ModelSelectionView`,
    `RegionForm`, `RewindView`, `SchedulerView`, `SkyEvalView`, `StartRunPanel`, `TravelDaysView`, `UserAddPanel`,
    `UserChangePicks`, `UserEditAccount`, `travelDays`, `useLocationEditor`, `useSchedulerDay`.
  - F2: `AskConversation`, `OutcomeRatingBlock`, `PostcodeCapture`, `SubRegionSettingsSection`, `createEventSource`.
  - F3: `AuroraForecastModal`, `WindowFirstMapPane`, `bigSeas`, `hourlyComfort`, `windowFirstCards`, `windowFirstSpots`.
- **Rule:** land F1–F3 **before** the frontend debt work starts. The edits are tiny, and moving an unfixed line turns the gate red. If a
  branch already has one of these files open, that branch makes the Sonar fix and the batch drops the file.
- `windowFirstCards.js:734` should ride with the debt plan if that plan changes the function's parameters anyway.
- The six duplicate pairs (§5b) also fit the frontend debt plan better than this one.

**The MapView series.** All 8 findings in `MapView.jsx` ride with it (lines 673, 894, 922, 941, 968, 1323, 1414, 1479). No batch
here touches that file. M20a and M22 already write `void` for their two. M21 should carry 673, 894 and 1479, and M23 should
carry 922, 941 and 968. After M23, none should be left. If the series stops early, one small PR finishes them.

**Other open branches.** I compared five with `main` (`mapview-m20a`, `mapview-m20b`, `mapview-m22`, `ask-sheet`,
`place-panel-focus`). None touches a file in any batch. `ask-sheet` does add a shared hook, `useAppInertWhile`, which is most of the
fix for the inert-page pair in §5b, so reuse it. Check again before each wave.

## 9. Decisions for the owner

**Decided by the owner, 2026-12-25:** exclude the mock-ups; delete the root `Dockerfile`; delete `migrate-pgdata-path.sh` (the 2.45.13
deploy log verified the live data under `/home`); run nginx without root, alone in its own release. The rest are open.

| # | Decision | My recommendation |
|---|---|---|
| 1 | Mark list A (10), now | **Yes.** With G1 it turns the gate green |
| 2 | Mark lists B and C (109) | **Yes**, in one sitting |
| 3 | Exclude the mock-ups | **Yes**, knowing what it hides (§5a) |
| 4 | Change the new-code setting | **No.** It would turn the gate green by forgetting, not fixing |
| 5 | Delete the unused root `Dockerfile` | **Yes** |
| 6 | Run nginx without root | **Yes**, alone in its own release |
| 7 | Have Sonar read the Java | **Not in this series.** See below |
| 8 | Delete `migrate-pgdata-path.sh`, if the move is done | **Yes.** Done in S3 (PR #2626) |
| 9 | Make the SonarCloud check required on PRs | **Yes, once `main` has been green for two weeks.** Until then it could block unrelated work |

**On 7.** SonarCloud has 2,980 files and none is Java, though the repo has 2,397 Java files. Its automatic analysis is documented
as accepting only 10 MB of Java. We have about 27 MB, or 9 MB without the tests. That is the likely cause; I did not confirm it.
Reading the Java would need a scanner step in CI, and would open a new backlog of unknown size. The Java is not unguarded:
Checkstyle, SpotBugs with its security rules, coverage floors and CodeQL all cover it. But **"SonarCloud is green" must not be read as
"the backend is clean"**.

## 10. Order, and how long

1. **Now:** list A, and G1. Green.
2. **First wave, side by side:** W1, F1, F2, F3, S4. F1–F3 go early, to get ahead of the debt plans.
3. **Second wave:** S1, S3, T1, E1, X1.
4. **Third wave:** S2, D1, D2, P1. The owner marks lists B and C at any point.
5. **On its own:** N1, after D2.
6. **After the MapView series:** duplication.

**Count:** 16 PRs, or 14 if the owner declines N1 and X1. Then 4 or 5 for duplication.

**At once:** the files do not clash, so five can be built together. More would not finish sooner, because merges are one at a time. At
about 15 minutes of CI each, 16 merges need **at least 4 hours** in a row, before any Codex round or re-run. Each PR usually needs one or
two more CI runs for review fixes, so expect more like 8 to 12 hours of CI in all. The slow parts will be the new script tests in S1 and
S3, and the owner's watched release.

**At the end:** 0 open findings, if every decision is a yes and MapView reaches M23. The gate is green well before that.

## 11. What I did not check

- **No fix has been seen by SonarCloud.** I expect each to close its finding, because the repo's existing `void` and `[[` lines are
  not flagged. Only an analysis proves it. The same goes for "green after the eleven".
- I classified the 327 shell lines with a script and by running the tests. I did not read each by eye. The table of outside numbers in §6 may
  be missing one.
- I read samples of the mock-up findings, not all 171.
- The full frontend and backend test suites were not run on any change. Script tests and ShellCheck were, in a scratch copy, with
  ShellCheck 0.12.0. CI uses 0.11.0.
- Whether any test runs `rollback.sh` from start to end.
- Whether emails still look right with `lang` added. I expect no visible change.
- Whether nginx works without root here.
- What the third-party actions download when they run.
- The two debt plans, which were not published.
- SonarCloud's signed-in settings: the rule set, and who may mark a finding.
- Whether the live site's admin password has been changed. I took the owner's word.
