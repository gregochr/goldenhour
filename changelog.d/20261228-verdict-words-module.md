### Changed — the verdict words live in one file

Worth it, Maybe and Poor, and the sentences built from them, now come from
`frontend/src/utils/verdictWords.js`, so renaming one is a single edit (phase 1 of
`docs/engineering/verdict-words-plan.md`). A test fails if the public guide's words differ from it.
Nothing on screen changes.
