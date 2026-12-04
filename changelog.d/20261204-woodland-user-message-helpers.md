### Engineering — Woodland prompt: user-message formatting helpers

The null-tolerant formatting in `WoodlandPromptBuilder.buildUserMessage` is now a set of named private helpers, which lowers its complexity. There is no behaviour change: the prompt text is byte-identical, pinned by a new golden test (`WoodlandUserMessageGoldenTest`).
