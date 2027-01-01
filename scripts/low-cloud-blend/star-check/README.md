# The star check

Before the low-cloud blend is switched on two and three days ahead, see what it does to stars. The plan is
`docs/engineering/low-cloud-blend-all-days-plan.md` §6 and §10 (§10 wins). One night of stored two- and
three-day sky requests made while "Record what it says" was ticked (the Batch Far-Term tab of Model Config) is sent again to Haiku 5.5 (thinking), each with
today's figures and with the blend's. Nothing is shown to readers. **It spends real money: about $0.25,
refused above an estimate of $1.**

## Run it

On your Mac, in a checkout of **the release production is running** (the stored prompts are checked against
this checkout's), with JDK 25. Start on the morning after the recording night, in this folder.

```bash
cd scripts/low-cloud-blend/star-check   # the exports and run/ must be in or under the folder you run from

# 1. Export that night's requests (read-only). The date is the UTC date of the run.
cat export.sql | ssh dockermacmini "docker exec -i goldenhour-db psql -X -At -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -v night=2027-01-02" > night1.jsonl

# 2. Choose the slots.
python3 -I choose.py night1.jsonl --out run

# 3. Rewrite, check and price. Sends nothing.
python3 -I send.py run

# 4. Send. Paste the key at the silent prompt, so it is never on a command line. Batches can take a while.
read -rs ANTHROPIC_API_KEY && export ANTHROPIC_API_KEY
python3 -I send.py run --confirm

# 5. The result.
python3 -I analyse.py run > run/report.md; cat run/report.md
```

On the production machine itself, drop the `ssh dockermacmini "…"` wrapper and run the `docker exec …` part with
`< export.sql > night1.jsonl`.

- **A group is short** (step 2 says which): export the next night too (`-v night=…` into `night2.jsonl`) and run
  `python3 -I choose.py night1.jsonl night2.jsonl --out run`. An extra night only works while only "Record what it
  says" is ticked on that tab: afterwards the stored messages already hold the blend and the export skips them.
  So do not switch on before the check is finished.
- **Step 4 stops or is interrupted:** run it again. The batch ids are kept in `run/batch/batches.json` and are
  collected, not sent again. Do not delete that file. Check out nothing else in between.
- **A dry run** that sends nothing: `python3 -I send.py run --fake`, then
  `python3 -I analyse.py run --runs run/fake/runs.csv`. Its stars are made up.
- `*.jsonl` and `run/` hold production messages and are ignored by git.

## What is chosen

Two days ahead: 50 slots where the blend is 20 or more points higher than today's cone, 50 where it is 20 or
more lower, 50 that moved by under 10, and 50 sent twice on today's message for chance. Three days: up to 20
higher and 20 lower. Both cones at most 80. No slot (place, date, event) in two groups; places and the two
events are spread; the seed is fixed. A two-day group under 30 is refused. A three-day group under 10 drops
both three-day groups (no verdict, nothing sent for them).

## What is rewritten

Only the sun-side low cloud: the cone, the far point, the trend hours (the event hour is the cone), the upwind
point, and with them the labels `PromptBuilder` derives from them. The figures are read back from the stored
message and rendered again by `PromptBuilder` itself (`StarCheckRewrite`, test scope), the way
`LowCloudBlendStep.swap` changes the data: a blend with no upwind figures removes the upwind line. Before
anything is sent, every message must come back byte for byte from its own figures, agree with the recorded
today figures, and carry the hash of this checkout's system prompt.

The requests are those of `PromptReplayHarnessTest`'s Batch mode: production's system prompt, schema,
thinking and effort settings and `max_tokens`, model `HAIKU_55_T` only.

## The marks (fixed in `analyse.py`)

- Moved-under-10 group: stop if stars change on 25 points or more above the chance group.
- Blend 20+ higher: the average star must fall. Blend 20+ lower: it must rise. "Change" is the reply on the
  blend's message minus the reply on today's.
- Three days: direction only, each group at least 10 usable, otherwise two days ahead only.
- A two-day group with under 30 usable pairs: no verdict.

Exit 0: two days passes. 1: stop. 2: bad input or no verdict.

## Tests

```bash
python3 -m unittest discover -s tests
cd ../../../backend && ./mvnw test -Dtest='StarCheck*Test'
```
