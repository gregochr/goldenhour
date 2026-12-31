### Removed — the bluebell rating

The bluebell prompt, condition score, batch lane, visitor, "Bluebell conditions" hot topic and card badge are gone
(`docs/engineering/place-highlights-plan.md` S1). An in-season bluebell wood is now handled exactly as it is out of
season: an enclosed wood by the woodland prompt, every other place by the sky prompt. Hillsides with bluebells are
therefore rated on the sky alone, and no sky or woodland prompt changed. The forecast API no longer carries
`bluebellScore`, `bluebellSummary` or `bluebellExposure` on an evaluation. Stored history (the `BLUEBELL` score rows,
old `bb-` batch ids, saved briefing JSON) still loads. The bluebell location type, season settings and map filter chip
remain until the next phase.
