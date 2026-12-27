### Docs — production's batch models, and the eval a sky prompt change waits for

The docs now say that Batch Near-Term and Batch Far-Term both run on Haiku 5.5 (thinking) (since 2026-12-23), and
the region headlines too (since 2026-12-24). A pull request that changes the sky prompt now waits for the owner's
Haiku 5.5 (thinking) Sky Eval instead of Haiku 4.5, so the check covers the model production uses.
