# Far-Term replay analysis

Judges a replay of stored Far-Term (Haiku, T+2/T+3) sky prompts on `HAIKU_55_T` (candidate), `HAIKU`
(incumbent) and `SONNET_55` (yardstick), one run each, against six pass bars fixed in advance (in
`analyse.py`, `measure`).

1. **Export** (production, read-only): `cat export.sql | ssh dockermacmini "docker exec -i goldenhour-db psql -X -At -U goldenhour -d goldenhour -v ON_ERROR_STOP=1" > export.jsonl`
2. **Split** into the manifest and one prompt file per row:

   ```bash
   python3 -I - export.jsonl manifest.csv prompts <<'PY'
   import csv, json, pathlib, sys
   source, manifest, out = sys.argv[1:]
   rows = [json.loads(line) for line in open(source, encoding="utf-8") if line.strip()]
   pathlib.Path(out).mkdir(parents=True, exist_ok=True)
   for row in rows:
       name = f"{row['evaluation_id']}.{'coastal' if row['coastal'] else 'inland'}.txt"
       (pathlib.Path(out) / name).write_bytes(row.pop("user_message").encode("utf-8"))
   with open(manifest, "w", newline="", encoding="utf-8") as handle:
       writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
       writer.writeheader()
       writer.writerows(rows)
   PY
   ```
3. **Replay** with `PromptReplayHarnessTest` (`REPLAY_PROMPTS_DIR`, `REPLAY_MODELS=HAIKU_55_T,HAIKU,SONNET_55`,
   `REPLAY_N=1`). It spends real money; its Javadoc has the confirmation and resume settings.
4. **Judge**: `python3 -I analyse.py --runs runs.csv --manifest manifest.csv > report.md`.
   Exit 0 pass, 1 fail, 2 bad or incomplete input (no verdict).

Tests (not run by CI, like `scripts/far-cloud-p1`): `python3 -I test_analyse.py -v`.

Reading the report:

- Every comparison uses only prompts all three models rated. Bar 6 counts over all prompts.
- A failure row, an empty rating or a rating outside 1 to 5 is "no usable rating".
- With no prompt rated by all three, or no twin pair, there is no verdict (exit 2).
- In the inland/coastal splits, mixed pairs and groups are in neither.
