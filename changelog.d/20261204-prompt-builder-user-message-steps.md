### Engineering — Sky prompt: buildUserMessage split into named append steps

`PromptBuilder.buildUserMessage` is now a sequence of named `append*` steps (core readings, directional cloud, cloud approach, mist trend, dust context, inversion forecast, forecast reliability) instead of one 245-line method. The sky prompt's user message is byte-identical; `PromptGoldenMasterTest` proves it.
