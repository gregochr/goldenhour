# P1 runbook (owner)

P1 measures wasted trips, the canvas rule and far cloud decks on the forecast history we already hold.
Plan: [docs/engineering/far-cloud-p1-plan.md](../../docs/engineering/far-cloud-p1-plan.md). Run everything
from this directory unless a command says otherwise. Outputs land in `out/` (git-ignored, as are `*.csv`
and `cache/`).

## 0. Prerequisites

- Python 3, standard library only. Nothing to install.
- JDK 25 and `ANTHROPIC_API_KEY` in your shell, for the Part D Maven replay only. On a Mac with only JDK 23, add
  `-Djava.version=23 -Dmaven.compiler.enablePreview=true -DargLine=--enable-preview` to every `./mvnw` command here
  (the test sources use the class-file API, which JDK 23 treats as preview; without it test compilation fails). Never paste the key into a
  file or command line; export it in the shell that runs Maven.
- Network to open-meteo.com for `probe.py`, `case.py` and `size.py` (the API has a daily budget; the scripts
  count it and resume from `cache/`). `premise.py` and `replay_set.py` need no network.
- SSH access to the production host for the exports. `<host>` below is that machine, e.g. `gregochr@<host>`.

## 1. Exports (read-only SQL; run once)

Stored prompts are pruned after 30 days, so **export prompts first**. From the Mac (the `.sql` is read
locally, the CSV lands locally):

```
cd scripts/far-cloud-p1
ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' < export_prompts.sql  > p1_prompts.csv
ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' < export_forecasts.sql > p1_forecasts.csv
ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' < export_summary.sql   > p1_summary.csv
```

(On the host itself, drop the `ssh ...` wrapper and run the `docker exec ...` part with `< file.sql > file.csv`.)

Check them:

- `p1_prompts.csv` must be non-empty: `head -c 400 p1_prompts.csv` shows the header
  `evaluation_id,location_id,loc_name,...,user_message`. Line counts mislead (messages contain newlines).
- `head -1 p1_forecasts.csv` starts `evaluation_id,location_id,target_date,...` and **ends `loc_tide_types`**.
  Without that column `replay_set.py select` refuses to run: re-export.
- `p1_summary.csv` is small; read it whole.
- A psql error stops the export (`ON_ERROR_STOP=1`); an empty CSV means it failed. Do not commit the CSVs.

## 2. Part B: premise check (no network)

```
python3 premise.py p1_forecasts.csv --out out/
```

Writes `out/part_b.md`, `out/slots.csv` and `out/region_events.csv`.

## 3. Part D: replay (spends real money; read the estimate first)

```
# a. build the set. Prints counts and a COST RANGE; writes /tmp/p1-replay/*.txt, training/, manifest.csv
python3 replay_set.py select --prompts p1_prompts.csv --forecasts p1_forecasts.csv --out /tmp/p1-replay --runs 3

# b. build the R1 system prompt from the production one
(cd ../../backend && ./mvnw test -Pprompt-regression -Dtest=PromptReplayHarnessTest#dumpSystemPrompts -DREPLAY_DUMP_SYSTEM_PROMPTS_DIR=/tmp/sp)
python3 replay_set.py build-r1 --system-prompt /tmp/sp/system-inland.txt --patch r1_system_prompt_patch.md --out /tmp/sp/system-r1.txt
```

`dumpSystemPrompts` prints which files it wrote (or "WROTE NOTHING" if the directory is unset). `build-r1`
exits 1 if any patch text is missing or not unique.

**Stop and read before spending:** `r1_system_prompt_patch.md` (six replacements; the fiery_sky cap of 55 is
your choice) and the cost range from step a. The range is the assumed 3,500 input + 400 output tokens per
call times 1 to 1.5; thinking tokens bill as output and are not in the assumption, and prompt caching is
ignored. Approve before step c.

```
# c. one run per arm, from backend/. REPLAY_N=3. Copy runs.csv away after each: the next run overwrites it.
cd ../../backend
export ANTHROPIC_API_KEY=...        # in your shell only
T=(-Pprompt-regression -Dtest=PromptReplayHarnessTest#replayStoredPrompts)   # an array: zsh does not word-split

# arms 1-3: production prompt on SONNET_55, SONNET, HAIKU
mkdir -p /tmp/p1-arms/arm1 /tmp/p1-arms/arm4 /tmp/p1-arms/training /tmp/p1-arms/hauxley
REPLAY_PROMPTS_DIR=/tmp/p1-replay REPLAY_N=3 ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/arm1/runs.csv

# arm 4: R1 prompt on SONNET_55 (the file must be the INLAND prompt; a coastal one is rejected)
REPLAY_PROMPTS_DIR=/tmp/p1-replay REPLAY_N=3 REPLAY_MODELS=SONNET_55 REPLAY_SYSTEM_PROMPT_FILE=/tmp/sp/system-r1.txt ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/arm4/runs.csv

# training cases (Angel 14:22 run 101110, Low Hauxley 86677 if still stored) on all three models, production prompt
REPLAY_PROMPTS_DIR=/tmp/p1-replay/training REPLAY_N=3 ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/training/runs.csv

# the pinned Low Hauxley prompt (hard stop: must stay 4 on arms 1, 2 and 4): production, then R1
mkdir -p /tmp/p1-hauxley && cp src/test/resources/p0-replay/low-hauxley-1004.coastal.txt /tmp/p1-hauxley/
REPLAY_PROMPTS_DIR=/tmp/p1-hauxley REPLAY_N=3 ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/hauxley/runs.csv
REPLAY_PROMPTS_DIR=/tmp/p1-hauxley REPLAY_N=3 REPLAY_MODELS=SONNET_55 REPLAY_SYSTEM_PROMPT_FILE=/tmp/sp/system-r1.txt ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/hauxley/runs-r1.csv
cd ../scripts/far-cloud-p1
```

**Batch variant (half price; same prompts, same bodies, results in minutes to hours).** Add `REPLAY_BATCH=true`
to any arm above. The harness submits one Message Batch per model instead of direct calls, after a one-request
primer batch per system prefix so the real requests read a 1-hour prompt cache (`REPLAY_PRIMER_WAIT_SECONDS`,
default 180, 0 = skip), then polls (`REPLAY_BATCH_POLL_SECONDS`, default 30; give up after
`REPLAY_BATCH_DEADLINE_MINUTES`, default 1440) and writes the same `runs.csv` and `summary.md`, with extra
`mode`, `batch_id` and token columns at the end (`replay_set.py` reads by column name, so it takes either).

It prints the request count per batch and a cost estimate, **then refuses to submit unless
`REPLAY_CONFIRM_COST` equals the printed total request count** (primers included). So run each arm twice: the
first time without it (the test fails with `Refusing to submit N request(s): set REPLAY_CONFIRM_COST=N`, having
spent nothing), the second with the number typed back. Option A, three arms, one run each (works in zsh and
bash; the settings are plain exports and `${T[@]}` is an array, so nothing depends on word splitting):

```
cd ../../backend
export ANTHROPIC_API_KEY=...        # in your shell only
T=(-Pprompt-regression -Dtest=PromptReplayHarnessTest#replayStoredPrompts)
export REPLAY_BATCH=true REPLAY_N=1 REPLAY_PROMPTS_DIR=/tmp/p1-replay
mkdir -p /tmp/p1-arms/arm1 /tmp/p1-arms/arm4

# arm 1: production prompt on SONNET_55 and SONNET (one batch each)
export REPLAY_MODELS=SONNET_55,SONNET
unset REPLAY_SYSTEM_PROMPT_FILE REPLAY_CONFIRM_COST
./mvnw test "${T[@]}"                                  # prints the plan and refuses: read N
REPLAY_CONFIRM_COST=<N> ./mvnw test "${T[@]}"          # submits and waits
cp target/p0-replay/runs.csv /tmp/p1-arms/arm1/runs.csv
cp target/p0-replay/batches.json /tmp/p1-arms/arm1/batches.json

# arm 4: R1 prompt on SONNET_55
export REPLAY_MODELS=SONNET_55 REPLAY_SYSTEM_PROMPT_FILE=/tmp/sp/system-r1.txt
./mvnw test "${T[@]}"                                  # plan, refuses
REPLAY_CONFIRM_COST=<N> ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/arm4/runs.csv
cp target/p0-replay/batches.json /tmp/p1-arms/arm4/batches.json
unset REPLAY_BATCH REPLAY_MODELS REPLAY_SYSTEM_PROMPT_FILE   # so a later direct arm is not batched
```

**Trimmed Option A (about half the calls; the plan §12 step 2 recipe).** A stored production rating is one
sample from the model that made it, for that exact prompt, so it is that model's arm for free. `split` copies
the set into one directory per replay that is still needed, and `compare` uses the stored rating where the
model was not replayed. Nothing in `/tmp/p1-replay` is moved or changed.

```
python3 replay_set.py split --set /tmp/p1-replay --out /tmp/p1-replay-arms          # all 3-stars
python3 replay_set.py split --set /tmp/p1-replay --out /tmp/p1-replay-arms --three-sample 300   # or a seeded 300
python3 replay_set.py split --set /tmp/p1-replay --out /tmp/p1-replay-arms --control-sample 150  # recommended: + the control
```

| directory | prompts (2026-10-14 set) | replayed on | why |
|---|---|---|---|
| `need-sonnet/` | 1,112 (513 go, 599 3-star) | `SONNET`, production prompt | SONNET_55 rated these, so its arm is stored |
| `need-sonnet55/` | 204 (145 go, 59 3-star) | `SONNET_55`, production prompt | HAIKU rated these (Haiku is not a D-2 arm) |
| `r1-gos/` | 658 (go group only) | `SONNET_55`, R1 prompt | a 3-star tells R1 nothing: it can only demote |
| `training/` | 2 | all models, step c | as before |
| `control-sonnet55/` | N (`--control-sample`, 150 recommended; 69 go + 81 3-star at 150) | `SONNET_55`, production prompt | the noise floor: the same model on prompts it already rated (below) |

`split` refuses a target directory that already holds files (they would be replayed and billed), and prints
the calls and the **batch** cost per directory: half the standard `cost.*` prices, the same assumed 3,500 input
and 400 output tokens as `select`, thinking tokens and caching not included. Full 3-star group: **1,974 calls,
about $13.9 to $20.9**; `--three-sample 300`: **1,616 calls, about $11.0 to $16.6**. With
`--control-sample 150` the control adds 150 calls and **about $0.8 to $1.2** (`SONNET_55` at batch prices):
**2,124 calls, about $14.7 to $22.1** at the full 3-star group, **1,766 calls, about $11.9 to $17.8** at
`--three-sample 300`. It also writes `arms.json`, which `compare` checks the runs against.

**Why the control exists.** A stored rating is not a random sample of what its model says: the `three` group
is 3 by construction and the `go` group is 4 or more, so it was selected on its own value. Replay either group
and it regresses toward the mean, whichever model or prompt does the replaying: some gos fall below 4 and some
3-stars rise to 4 with **no** real difference. `compare` would otherwise read that drift as an effect (R1 "takes
x% of gos below 4", SONNET "rates y% of SONNET_55's 3-stars 4 or higher"). `--control-sample N` replays a seeded
random N of the SONNET_55-stored prompts (go and 3-star drawn in proportion to their size in that pool, from the
whole pool, never from what `--three-sample` kept) on **SONNET_55 with the production prompt**, the very model and
prompt that made the stored rating, so any move off it is selection plus sampling noise and nothing else.
`compare` prints that as the noise floor and sets it beside the two raw lines that read stored ratings (below).
It is the one deliberate self-replay, so `split` and `compare --arms-json` exempt it from the "replayed on the
model that rated it" refusal and instead refuse it on any model but SONNET_55, any prompt but the production one,
or any prompt SONNET_55 did not rate. It is never an arm: it is not pooled with, paired against or counted in any
decision line (a control prompt is also in `need-sonnet/` and, for a go, `r1-gos/`; that is intended).

Three Maven runs (four with `--control-sample`), each twice (the first prints the cost gate and spends nothing,
the second types the number back), from `backend/`:

```
cd ../../backend
export ANTHROPIC_API_KEY=...        # in your shell only
T=(-Pprompt-regression -Dtest=PromptReplayHarnessTest#replayStoredPrompts)
export REPLAY_BATCH=true REPLAY_N=1
mkdir -p /tmp/p1-arms/need-sonnet /tmp/p1-arms/need-sonnet55 /tmp/p1-arms/r1-gos /tmp/p1-arms/control-sonnet55
unset REPLAY_SYSTEM_PROMPT_FILE REPLAY_CONFIRM_COST

# 1. SONNET (4.6) on what SONNET_55 rated
export REPLAY_PROMPTS_DIR=/tmp/p1-replay-arms/need-sonnet REPLAY_MODELS=SONNET
./mvnw test "${T[@]}"                                  # prints the plan and refuses: read N
REPLAY_CONFIRM_COST=<N> ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/need-sonnet/runs.csv
cp target/p0-replay/batches.json /tmp/p1-arms/need-sonnet/batches.json

# 2. SONNET_55 on what HAIKU rated
export REPLAY_PROMPTS_DIR=/tmp/p1-replay-arms/need-sonnet55 REPLAY_MODELS=SONNET_55
./mvnw test "${T[@]}"
REPLAY_CONFIRM_COST=<N> ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/need-sonnet55/runs.csv
cp target/p0-replay/batches.json /tmp/p1-arms/need-sonnet55/batches.json

# 3. SONNET_55 with the R1 prompt on the go group
export REPLAY_PROMPTS_DIR=/tmp/p1-replay-arms/r1-gos REPLAY_MODELS=SONNET_55 REPLAY_SYSTEM_PROMPT_FILE=/tmp/sp/system-r1.txt
./mvnw test "${T[@]}"
REPLAY_CONFIRM_COST=<N> ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/r1-gos/runs.csv
cp target/p0-replay/batches.json /tmp/p1-arms/r1-gos/batches.json

# 4. (only with --control-sample) SONNET_55 with the PRODUCTION prompt on N prompts SONNET_55 already rated
unset REPLAY_SYSTEM_PROMPT_FILE      # the control must NOT carry the R1 prompt
export REPLAY_PROMPTS_DIR=/tmp/p1-replay-arms/control-sonnet55 REPLAY_MODELS=SONNET_55
./mvnw test "${T[@]}"
REPLAY_CONFIRM_COST=<N> ./mvnw test "${T[@]}"
cp target/p0-replay/runs.csv /tmp/p1-arms/control-sonnet55/runs.csv
cp target/p0-replay/batches.json /tmp/p1-arms/control-sonnet55/batches.json
unset REPLAY_BATCH REPLAY_MODELS REPLAY_SYSTEM_PROMPT_FILE REPLAY_PROMPTS_DIR REPLAY_CONFIRM_COST
cd ../scripts/far-cloud-p1

python3 replay_set.py compare --manifest /tmp/p1-replay/manifest.csv --arms-json /tmp/p1-replay-arms/arms.json \
  --runs /tmp/p1-arms/need-sonnet/runs.csv,need-sonnet /tmp/p1-arms/need-sonnet55/runs.csv,need-sonnet55 \
         /tmp/p1-arms/r1-gos/runs.csv,r1-gos --slots out/slots.csv --out out/part_d.md
# with the control, add:  /tmp/p1-arms/control-sonnet55/runs.csv,control-sonnet55
```

**Scripted run.** `run_option_a.sh` (this directory) does the Maven plan/confirm pairs above for you, in the order
`need-sonnet`, `need-sonnet55`, `r1-gos`, `control-sonnet55`, then `training-r1` (the 2-prompt training set on
`SONNET_55` with the R1 prompt, `REPLAY_N=20`). It reads the split from `$P1_HOME/p1-replay-arms/` and
`$P1_HOME/sp/system-r1.txt` (`P1_HOME` defaults to `~/goldenhour-p1`), needs `ANTHROPIC_API_KEY` exported in the
shell and never prints or writes it, and puts each arm's `plan.log`, `run.log` (and `run-resume.log` after a retry), `runs.csv`, `summary.md` and
`batches.json` in `$P1_HOME/arms/<arm>/` (use those paths, with the arm name as the label, in `compare`).

```
scripts/far-cloud-p1/run_option_a.sh --max-usd 30     # plan each arm, ask "Submit N requests for <arm>? [y/N]"
scripts/far-cloud-p1/run_option_a.sh --yes --max-usd 30   # no questions; the --max-usd ceiling still applies
scripts/far-cloud-p1/run_option_a.sh --dry-run            # fake plan, no Maven, writes nothing under $P1_HOME
scripts/far-cloud-p1/run_option_a.sh --only r1-gos        # one arm
MVN_JDK_FLAGS= scripts/far-cloud-p1/run_option_a.sh       # JDK 25 machine: drop the three JDK 23 flags
```

Per arm it runs Maven once without `REPLAY_CONFIRM_COST` (spending nothing), prints the request count and the cost
estimate, asks (unless `--yes`), then runs it again with `REPLAY_CONFIRM_COST=<N>`; a failed run is retried once
with `REPLAY_BATCH_RESUME=true`. `--max-usd X` aborts, submitting nothing, when an arm's printed **ceiling**
estimate (every reply at `max_tokens`) is above X; it is checked per arm, not summed over arms. An arm whose
`runs.csv` already exists in `$P1_HOME/arms/<arm>/` is skipped, so a rerun picks up where an earlier one stopped.
A run that finishes with failed attempts is still kept, flagged `submitted, F/T FAILED` in the summary. Anything already in
`backend/target/p0-replay` is moved to a `previous-<time>/` folder before a paid run. If an arm fails twice the script stops (the next arm would be refused while `batches.json` holds uncollected
batches); finish that arm by hand (check the console for an orphan batch first, as in the safety notes below) with
`REPLAY_BATCH_RESUME=true` and the same settings, copy its three files
into `$P1_HOME/arms/<arm>/` (`runs.csv` last), and rerun. Ctrl-C does not cancel a batch that was submitted.

Label each `runs.csv` with its directory name (`,need-sonnet`): that is how `--arms-json` matches a run to
its directory, and `compare` exits 2, writing nothing, if a run is on the wrong model or system prompt, holds a
prompt that is not in its directory, or replays a prompt on the model that already rated it. `stored` is a
reserved label.

The report then has, per replayed arm, the usual section, a `stored/SONNET_55 [production]` section marked
**STORED RATINGS, NOT A REPLAY** (it can show no fall or rise), and a **Decision lines** section: one line for
D-2 (the 4-star share of the 3-star sample, SONNET_55 vs SONNET, paired on the prompts that have both, with
numerator, denominator and how many of each side are stored vs replayed; a pair with a stored side goes on a
separate ONE-SIDED line, never into the gap) and one for D-1 part 2 (the share of
go prompts the R1 arm takes below 4, with the 15% cap). Expected calls: **about 1,112 + 204 + 658** at the full
3-star group (+ N for the control).

With a control run loaded the report adds a **CONTROL** section (the noise floor: of the control prompts, the
share whose replay moved off the stored rating, the control gos that fell below 4 and the control 3-stars that
rose to 4 or more, each as numerator/denominator over the prompts with a rated attempt), a **net** line under
the D-1 part 2 line (R1's below-4 share minus the control gos' own; descriptive only, the raw line above it
keeps the 15% cap), and a **floor** line under the ONE-SIDED D-2 line (SONNET's rise-to-4 share against the control 3-stars').
The 15% cap in plan §6 D-1 is on the **raw** share and stays there: `compare` never applies it to the net
figure, which only shows how much of the raw share the control reproduces with no R1 (a large floor means the
raw share is mostly drift, and that is for the owner to weigh). The control holds SONNET_55-stored prompts only, while R1 runs on every go (145 were rated by HAIKU).
The D-2 floor is set against SONNET's replays of SONNET_55-stored 3-stars only (a SONNET-stored side is not a
replay). A floor over fewer than 30 rated control prompts is printed with a THIN warning (one prompt is
100/n pp).

Read it with these limits in mind; they are the price of the trim:

- **A stored rating is one sample; a replay is not.** P0 found the replay 20 of 20 identical on the Angel, so a
  stored rating is probably what a replay would have said, but that is one prompt, not a measurement of the set.
- **The control measures the drift; it does not remove the selection.** It is one more replay of the same
  prompts by the same model, so it prices the regression to the mean in the other two lines, and a replay of
  its 3-stars on SONNET_55 is also a SONNET_55 side for them. `compare` deliberately does not pair those
  against the SONNET replays (a new decision line, not built; do not read D-2.1 off it by hand).
- **The 3-star group is 3 by selection, so D-2.1 cannot be confirmed from stored ratings.** For the 599 prompts
  SONNET_55 rated, its stored side is 3 for every prompt, 0% at 4 stars by construction, and D-2.1 needs
  SONNET_55 to be 8 points *above* SONNET. `compare` therefore prints those prompts as a **ONE-SIDED** line (how
  often SONNET rates a SONNET_55 3-star 4 or higher) with no gap figure, and prints a D-2 gap only over prompts
  where both sides were replayed. There are none in the trimmed run, so it can show SONNET_55 is *not* the
  generous one, not that it is. To get a real D-2.1 you must replay a sample of those 599 prompts on SONNET_55
  as well (a seeded 100 of them is about $0.5 to $0.8 at batch prices; put copies of the files in a directory
  of their own and run it as arm 2). The 59 HAIKU-rated 3-stars have a SONNET_55 replay and no SONNET one, so
  they are listed, not paired (and `--three-sample` may spend slots on them).
- **D-1 part 2 needs no stored arm**: it is the R1 replay against the stored go rating (>= 4 by selection).
  Angel and Low Hauxley (D-1 part 1) still come from the training and `hauxley` runs above.

`/tmp/p1-replay` for `REPLAY_PROMPTS_DIR` is the set from step a; the training and Low Hauxley sets take the same
`REPLAY_BATCH=true` prefix and their own `REPLAY_PROMPTS_DIR`.

Safety notes, all deliberate:

- Every batch id is written to `target/p0-replay/batches.json` the moment it exists. If the JVM dies or the
  deadline passes (the test then **fails**, and `runs.csv` holds `BatchNotCollected` rows: it is not a finished
  run), **rerun the same command with `REPLAY_BATCH_RESUME=true`**: it re-polls those ids and submits nothing
  that exists, so it needs no `REPLAY_CONFIRM_COST`. The one exception: if the run died before a model's batch
  was created (the plan it prints says `to submit`), that model is still to be spent and the confirmation is
  asked for again, for the printed number. A plan that changed since (prompts, models, `REPLAY_N`,
  system prompt) is refused on resume. A fresh run is refused while `batches.json` holds uncollected batches, so
  a second arm cannot overwrite the first arm's ids: collect or resume first, or delete the file knowing those
  batches still bill.
- A batch create is made with SDK retries off (a lost response may still have made the batch). If it fails,
  check the console at `console.anthropic.com` for an orphan batch before resuming.
- The estimate assumes about 400 output tokens a reply and a warm cache; the ceiling assumes every reply runs to
  `max_tokens`. Thinking tokens bill as output, so Sonnet 5.5 lands between the two. `summary.md` reports the
  actual token totals and a cost computed from them (primer batches are not in `runs.csv`).

The harness's `system_prompt` column in `runs.csv` keeps the production and R1 arms apart even in one
comparison. Then read the results:

```
python3 replay_set.py compare --manifest /tmp/p1-replay/manifest.csv \
  --runs /tmp/p1-arms/arm1/runs.csv,arm1 /tmp/p1-arms/arm4/runs.csv,arm4 \
         /tmp/p1-arms/training/runs.csv,training /tmp/p1-arms/hauxley/runs.csv,hauxley \
         /tmp/p1-arms/hauxley/runs-r1.csv,hauxley-r1 \
  --slots out/slots.csv --out out/part_d.md
```

`out/part_d.md`, per arm and model: gos (stored sky_rating >= 4, else rating) whose replay median falls
below 4; 3-star rows whose median rises to 4 or more; the per-location list; the premise class (Part B) of
the gos; the training rows and the pinned Low Hauxley prompt individually, with its hard-stop verdict.

Notes: the prompts replayed are the latest run before the event per slot (same rule as `size.py` and
`premise.py`); a latest run that is triaged, unrated or has no stored prompt is not a go. Coastal vs inland
is `loc_tide_types` non-empty (or a STORM SURGE block); residual: a coastal place with no stored tide
extremes used the inland prompt in production but is replayed coastal here. `--coastal-ids <file>` forces
evaluation ids to coastal.

## 4. Probe the API assumptions (must PASS before `case.py` / `size.py`)

```
python3 probe.py
```

Exits non-zero on any FAIL. If it stops at the hourly cap it sleeps to the next hour; add `--no-wait` to stop
instead (a re-run resumes from `cache/`).

What it established on 2026-10-14 (plan section 11): Previous Runs has no low/mid/high `_previous_dayN`, so
`case.py` and `size.py` read each model's **day-0** layers from the Historical Forecast API and report no
"as issued the day before" column; a 20-coordinate archive request keeps its order, and a sea point may be
answered from the neighbouring land cell (the probe reports those as "land-snapped", not as failures).
An `INFO` line in check (b) that says `_previous_day1 IS NOW SERVED` means the day-before arm can be restored.

## 5. Part A: the Angel's sun line

```
python3 case.py --row-csv p1_forecasts.csv --row-id 101110
```

Writes `out/case_2026-10-13.csv` and `.md`. Then do the **manual Meteosat step** the `.md` ends with: open
EUMETSAT's viewer for that evening and look along the printed bearing. That observation is the plan's only
non-model evidence. (`--dry-run` shows the call count without fetching.)

## 6. Part C: how common are far decks

```
python3 size.py p1_forecasts.csv --plan              # projected calls and days, no network
python3 size.py p1_forecasts.csv --pilot 100 --yes   # pilot: writes out/pilot.md and out/pilot.json
python3 size.py p1_forecasts.csv --yes               # full run: writes out/part_c.md
```

Without `--yes` a live run refuses and prints the exact command. The budget is per day: when it stops
(exit 2), re-run the same command later and it resumes from `cache/`. Read `out/pilot.md` before the full run. The pilot's reliability verdict is **per lead** (T+0 and T+1 each need 20 comparable pairs within 15 pp):
`size.py` then fetches forecast values only for the leads marked reliable and uses stored values for the rest.

## 7. Weak-canvas sizing (no network, no spend)

Sizes the Angel's 13 October shape (clear overhead, cirrus only at the horizon) and its mirror, a mid/high canopy
overhead rated 3 or lower, on the stored forecast rows. Definitions are at the top of `out/canvas.md` and in plan section 17.
Sizing only: it prints counts and shares and recommends nothing. It takes about a minute on the full export.

```
python3 canvas.py p1_forecasts.csv --out out/
```

Writes `out/canvas.md` and `out/canvas_weak_gos.csv` (every weak-canvas go with its slot key). The forecast export carries
no outcome ratings, so section 4 lists the slot keys to look up. To join your ratings, export them (personal data,
`user_id` is not exported) and re-run:

```
ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' < export_outcome_ratings.sql > outcome_ratings.csv
python3 canvas.py p1_forecasts.csv --out out/ --ratings outcome_ratings.csv
```

Tests: `python3 -m unittest tests.test_canvas` from this directory.

## 8. Over-forecast low deck (no network, no spend)

Measures the error class of 15 October: the forecast puts a low-cloud deck where ERA5 reads clear (a "phantom deck"),
and its mirror, over the whole `cloud_verification` history. It prints the forecast-against-ERA5 contingency for
observer and cone low cloud, the phantom-deck rate with Wilson intervals by model, event, month, days_ahead, region
and coastal/inland, signed error and MAE, what the rating or triage did on phantom-deck slots, whether an ERA5
mid/high canopy overhead co-occurred, and the 20 largest phantom decks. Definitions are at the top of `out/lowdeck.md`
and in plan section 18. Measurement only: it recommends nothing. ERA5 is a reanalysis, not an observation. Every Wilson
interval (W) has a 5-day date-block bootstrap interval (B) beside it, the headline table adds the 3- and 7-day
sensitivity, and a sensitivity line removes 2026-10-15. HIGH_CLOUD triage rows with no message, or one that does not
name low cloud, are their own outcome category. About 80 seconds on the full export (`canvas.py`: about 75).

```
python3 lowdeck.py p1_forecasts.csv --out out/
```

Writes `out/lowdeck.md` and `out/lowdeck_phantom.csv` (every T+0/T+1 slot that is a phantom deck on either variable,
with its ERA5 values and outcome). Tests: `python3 -m unittest tests.test_lowdeck` from this directory.

## 8a. Late low-cloud downgrades against ERA5 (offline, no network)

Measures the pre-registered question of `docs/engineering/late-downgrade-plan.md`: among slots where the T+0 run rated
lower than the T+1 run and read at least 20 points more horizon low cloud (the cone or the far reading, whichever rose
more), how often does ERA5 side with the T+1 run's low cloud, and is that more than ERA5's general disagreement with the
forecast would produce on its own (the mirror set, where the T+0 run rated higher, level-matched in three cloud bands)?
It prints the plan's ordered verdict first, with date-block bootstrap intervals (5-day blocks, 3 and 7 as sensitivity;
D and U resampled on the same days) and Wilson beside them, the sensitivities, the two trigger slots (Copt Hill 30 Nov and
Bamburgh Castle 5 Dec sunrise) with their values and whether each qualifies as a late downgrade, the slots with a T+1 run and
no T+0 run, and the descriptive splits. A T+0 stand-down on low cloud counts as rating 1. If the T+0 and T+1 ERA5 rows
disagree by more than 5 points on the driver in over 1% of eligible pairs it stops, prints those pairs instead of a verdict
and exits 3. Measurement only: it changes nothing in production. ERA5 is a reanalysis, not an observation. Needs a fresh
`export_forecasts.sql` run so November and December are in it (ERA5 lags about six days; the newest slots drop out and are
counted). About a minute on the full export.

```
python3 latedown.py p1_forecasts.csv --out out/ [--draws 2000] [--seed 20261014]
```

Writes `out/latedown.md` and `out/latedown_slots.csv` (every D and U slot, for case-by-case reading). Tests:
`python3 -m unittest tests.test_latedown` from this directory.

### Same-day mode (`--same-day`)

Plan: [docs/engineering/same-day-downgrade-plan.md](../../docs/engineering/same-day-downgrade-plan.md). Same definitions and
statistics, a different pair: L is the latest eligible `days_ahead = 0` run (the one served at the event) and E the latest
eligible `days_ahead = 0` run at least `--min-gap-hours` (default 2) before L's `forecast_run_at`. Output says "earlier T+0" and
"served T+0". Run it only once 16 Dec is verified (`GET /api/admin/cloud-verification`), after a fresh `export_forecasts.sql`.

```
python3 latedown.py p1_forecasts.csv --out out/ --same-day [--min-gap-hours 2] [--draws 2000] [--seed 20261014]
```

Writes `out/sameday.md` and `out/sameday_slots.csv` (every D and U slot, with a `subset` column: `O`, `O'` or empty). The report adds
the overwrite subset O (D slots where E was rated 3 or more and L was stood down on low cloud), its mirror O' and `S_O`
(level-matched, bootstrapped jointly; gates O 30 slots on 10 dates, O' 20 on 8; no verdict of its own), the same-day
sensitivities (gap of 4 hours or more, first eligible T+0 run as E, no stand-down, without 2026-12-16), splits (E and L run time,
L's lead to the event, a cone swing of 40 points or more), a selection report (paired against single-T+0 slots, and whether the
verdict covers sunsets only) and the Copt Hill 2026-12-16 sunset printout. Measurement only. `--min-gap-hours` needs `--same-day`;
the default mode's output is unchanged.

## 8b. Phantom deck under a forecast canopy (offline sizing, no network)

Sizes the candidate rule "do not stand down on low cloud alone when the forecast also shows a mid/high canopy >= 60"
on stored data (plan section 19): how many observer phantom decks had a forecast canopy, what the latest run did on
them, how many of ALL forecast-deck-plus-canopy slots ERA5 reads as obstructed, and the extra Claude evaluations per
day the rule would have caused by model era (with an ASSUMED token count per call; `--input-tokens` and
`--output-tokens` change it). The rule keys on forecast inputs only. Measurement only: it recommends nothing.

```
python3 canopydeck.py p1_forecasts.csv --out out/
```

Writes `out/canopydeck.md` (definitions at the top). About 30 seconds. Tests: `python3 -m unittest tests.test_canopydeck`.

## 8c. Replay of the rated forecast-deck-under-canopy analogues (spends real money; read the estimate first)

The slots the plan section 19 rule would release have no stored prompt, so this replays rated slots with the same forecast
shape (plan section 20). `select` writes the set and prints a cost range; the harness then prints its own plan and
refuses to submit until `REPLAY_CONFIRM_COST` equals the printed request count; `report` joins the runs to ERA5.

```
python3 canopyreplay.py select --prompts p1_prompts.csv --forecasts p1_forecasts.csv --out ~/goldenhour-p1/canopy-replay
cd ../../backend
export ANTHROPIC_API_KEY=...        # in your shell only
export REPLAY_BATCH=true REPLAY_N=1 REPLAY_MODELS=SONNET_55 REPLAY_PROMPTS_DIR=$HOME/goldenhour-p1/canopy-replay
T=(-Pprompt-regression -Dtest=PromptReplayHarnessTest#replayStoredPrompts)
./mvnw test "${T[@]}"                              # prints the plan and refuses: read N
REPLAY_CONFIRM_COST=<N> ./mvnw test "${T[@]}"      # submits and waits
cp target/p0-replay/runs.csv $HOME/goldenhour-p1/canopy-replay-arm/
cd ../scripts/far-cloud-p1
python3 canopyreplay.py report --manifest ~/goldenhour-p1/canopy-replay/manifest.csv --runs ~/goldenhour-p1/canopy-replay-arm/runs.csv --forecasts p1_forecasts.csv --out out/
```

Add the JDK flags from section 0 on a Mac with JDK 23. Writes `out/canopyreplay.md`. Tests: `python3 -m unittest tests.test_canopyreplay`.

## 8d. Broken low cloud, Phase A (no network, no spend)

Plan: [docs/engineering/broken-low-canvas-plan.md](../../docs/engineering/broken-low-canvas-plan.md) section 2. It asks
whether a gappy low deck (solar cone low 20-39% with no mid or high cloud anywhere) is forecast as a clear sky
often enough, and wrongly enough, to be worth a prompt rule. Phase A only reads exports.

**Export first.** Stored prompts are pruned after 30 days; the 31 Oct 2026 ones go about 30 Nov to 1 Dec, so run
section 1's three prompt, forecast and summary exports before then, and keep a durable copy. The new ratings
export adds a non-personal `by_admin` flag (the rating's account has the ADMIN role) and never exports a user id,
username or email:

```
ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' < bl_export_ratings.sql > bl_ratings.csv
```

**Size it.** Run on `p1_forecasts.csv` alone for the frequency, E1 and E2 numbers, or add the ratings and the
protocol start date:

```
python3 bl_size.py p1_forecasts.csv --out out/
python3 bl_size.py p1_forecasts.csv --ratings bl_ratings.csv --protocol-start 2026-11-20 --out out/
```

It writes `out/bl.md` and `out/bl_slots.csv`, prints which run it chose for the 31 Oct Angel of the North sunset
(expected evaluation 137844 or a later one) and prints the A5 gate as a decision block. The outcome is `proceed`,
`stop` (naming the criterion) or `waiting for protocol ratings`. The 31 Oct case and the `far-cloud-lid-plan.md`
section 1 training cases are excluded from every count. Only ratings on or after `--protocol-start` are protocol
evidence; without it nothing is, so with criteria 1 and 2 met the outcome is "waiting". The decision uses your own
(`by_admin`) ratings; other readers are reported beside them. An optional `--locations 1,2,3` restricts the
population to those location ids (criterion 2 is then "at your usual locations"; without it, it is all sky
locations, a looser test). Every path (the inputs and `--out`) must be inside the directory you run the script from, after symlinks and `..` are resolved, and the inputs must be existing `.csv` files; anything else is refused with exit code 2 before anything is read or written. Check the 20 example summaries in `out/bl.md` section 3 by eye: they show whether the E2
phrase matcher is reading the summaries the way you would.

**The protocol (A4).** Historic ratings are descriptive only: broken low cloud is mostly noticed when it lights up.
The one habit: **whenever you watch a sunrise or sunset at a protocol location (Copt Hill, Penshaw Monument, Angel
of the North), rate it in "How was it?", whatever happened, including dull evenings and "nothing".** The class of
each rated slot is assigned afterwards from the stored forecast, so you never see it and do not need the list
below. Most evenings fall in no class and are simply not counted.

**Optional reminder list.** If you want to know which of today's events are in a class, list them blind. Replace
the ids in `locs` with your location ids (comma-separated, no spaces); the variable is required:

```
ssh gregochr@<host> "docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -v locs='1,2,3' -f -" < bl_today.sql
```

It lists, from the latest T+0 batch run for today's UK date, the slots that fall in one of five classes, but the
list is **deliberately blind**: it prints only the location, the event, the UK local event time and the sky_rating
stars, never the class or any cloud value. That is so you rate each evening without knowing which hypothesis it
tests. The classes are BL and CL as above, plus the far-shut canvas classes
([far-shut-canvas-plan.md](../../docs/engineering/far-shut-canvas-plan.md) section 5 A2): **FS** (a mid or high
canvas of at least 50%, cone low under 20%, far 226 km low at 80% or more) and **FO** (the same with far low under
50%, the control), plus **OL** (an overhead low deck: cone low under 20%, far low under 50%, overhead low 60% or
more, canvas or not; [overhead-low-deck-plan.md](../../docs/engineering/overhead-low-deck-plan.md) section 3 A2),
checked after BL and CL and before FS and FO. They are assigned afterwards from the stored forecast values by
`bl_size.py` (BL, CL) and a future `fs_size.py` (FS, FO, OL), never by you. Rate **every evening you watch, listed or not, whatever happened, including
"nothing"**: dull evenings matter as much as bright ones, because the comparisons need the controls. Rate in "How was
it?" on the Map tab; a "didn't see it" is dropped from the counts. Pick the date you start doing this, pass it as
`--protocol-start`, and re-export the ratings as you go. The BL gate needs at least 8 BL and 8 CL evenings and a
matched-forecast-star BL minus CL difference whose lower bound is above 0. `bl_size.py` reads the forecast export,
not this list, and files canvas slots under OTHER, so FS, FO and OL do not affect it. Tests:
`python3 -m unittest tests.test_bl_size`.

## 8e. Skipped-slot drift (offline, no network)

Part C of `docs/engineering/skipped-slot-drift-plan.md` (section 5, pre-registered): among rated slots left alone by a skip
(`SKIPPED_NO_REFRESH_NEEDED`, SETTLED or the evening deferral) whose fresh solar cone rose 20 points or more above the served
row's, is the next run more often a downgrade than for steady slots at the same cloud level? Needs Part B live (the three
`forecast_run_disposition` columns are null before it). **Earliest run: the 10th distinct date of B data** (day 1 is the first
date with a non-null cone), and before day 28 only when every count gate is met (population, steady and drifted); from day 28
it runs whatever the counts are, so an unmet gate gives INCONCLUSIVE (counts), RARE or INCONCLUSIVE (drifted). Disposition rows are pruned after 30 days, so export on the day you run, and keep the CSVs: the one allowed rerun
(day 42) joins the earlier export. Take both exports the same day, the same way as section 1:

```
cd scripts/far-cloud-p1
ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' < export_forecasts.sql     > p1_forecasts.csv
ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' < export_dispositions.sql > p1_dispositions.csv
python3 drift.py --forecasts p1_forecasts.csv --dispositions p1_dispositions.csv --out out/
```

The exports (and `--out`) must sit inside the folder you run from: `drift.py` refuses (exit 2) any input or output path that
resolves outside it. The commands above put them there.

`head -1 p1_dispositions.csv` starts `disposition_id,job_run_id,location_id,...` and ends `region_name`. Writes `out/drift.md` (counts,
gates, numbers 1 to 6, the verdict row, sensitivities and splits) and `out/drift_slots.csv` (one row per slot). Exit 3 means "no
verdict allowed yet" (before the 10th date, or a count gate unmet before day 28); the counts are still written. Pass several files to
`--forecasts` / `--dispositions` to join an earlier export (de-duplicated by id). Seed 20261217 and 2000 draws are fixed by the
plan. Measurement only: it changes nothing in production. Tests: `python3 -m unittest tests.test_drift` from this directory.

**The 27 January rerun** adds `--cutoff YYYY-MM-DDTHH:MM:SS` (UTC): the first low-cloud blend switch-on time. Read it from production's database: `SELECT to_char(date_trunc('second', min(changed_at AT TIME ZONE 'UTC')), 'YYYY-MM-DD"T"HH24:MI:SS') FROM low_cloud_blend_change WHERE setting IN ('RESCUE','TWO_DAYS','TWO_AND_THREE_DAYS');` (the Model Config card shows it too, in UK time). If it returns nothing, nothing has been switched on: leave the flag out.

## 9. Send back to Claude

`out/part_b.md`, `out/part_d.md`, `out/case_2026-10-13.md` (plus what you saw on Meteosat), `out/pilot.md`,
`out/part_c.md`, `out/canvas.md`, `out/lowdeck.md`, `out/canopydeck.md`, `out/latedown.md`, and `p1_summary.csv`. Not the prompt or forecast CSVs, and never the API key.
