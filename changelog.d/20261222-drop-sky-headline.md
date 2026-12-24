### Changed — sky ratings no longer write a headline

The sky and coastal rating prompts and output schema drop the `headline` field, which no screen showed
(`docs/engineering/model-registry-plan.md` Phase 5; the saving is still to be measured). Bluebell and woodland
ratings keep theirs, stored rows are unchanged, and no column or wire field is removed. Ask PhotoCast, the one
reader, now fills a spot's missing headline from the forecast's summary (quote-safe, at most 160 characters,
shorter or left out where the answer's budget is nearly full, never for unrated or out-of-line places), and is told to use its meaning without repeating distances or
percentages.
