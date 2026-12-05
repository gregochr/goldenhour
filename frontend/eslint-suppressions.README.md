# eslint-suppressions.json

The baseline of the size and complexity debt that existed when the six rules were switched on (`complexity`,
`max-lines`, `max-lines-per-function`, `max-statements`, `max-depth`, `max-params`; see `eslint.config.js`). It is
ESLint's bulk-suppressions file: `{ file: { rule: { count } } }`. Plan: `docs/engineering/code-quality-plan.md`.

- **It can only shrink.** CI's "Lint suppressions never rise" step compares the sum of every `count` with the base
  branch's file (`scripts/quality/ratchet_sum.py`) and fails if the sum went up.
- **A new violation fails `npm run lint`.** When a file has more violations of a rule than its count, ESLint reports
  EVERY violation of that file and rule, not just the new one. Fix the new one (or split the code); do not raise the count.
- **An unused suppression fails `npm run lint` with exit 2.** After a cleanup, run `npx eslint src --prune-suppressions`
  and commit the smaller file.
- **A violation that only moved** (code relocated to another file) is re-homed: prune first, then
  `npx eslint src --suppress-rule <rule>`. The sum stays equal; it must not rise.
- **Never run `--suppress-all` again.** It re-baselines everything, including debt added since.
- **No inline `eslint-disable` for the six rules.** `src/test/qualityDirectives.test.js` fails on any, naming the line.
