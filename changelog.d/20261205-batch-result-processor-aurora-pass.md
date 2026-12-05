### Refactor — the batch result processor's aurora path becomes its own pass

`BatchResultProcessor`'s aurora path moves into `AuroraBatchPass`, split into named steps, and the nine-way error-type and message chains become a table in `AnthropicErrorKinds`. Behaviour, log lines and write order are unchanged (pinned by a new order test); the code-metrics budget falls by 7 (413 to 406).
