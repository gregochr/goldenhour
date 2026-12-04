### Engineering — Ask: AskPromptBuilder takes a SystemPromptRequest

The Ask system prompt is now built from one `SystemPromptRequest` record (`of` plus `with` methods) instead of seven overloads of up to eleven arguments, and its per-question tail is split into small `append*` steps. Every prompt is byte for byte what it was, the cached static part included; the code-metrics budget drops from 496 to 489.
