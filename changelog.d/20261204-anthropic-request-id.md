### Added — failed Claude calls keep Anthropic's request ID

A failed Claude call's `api_call_log` row now stores the `request-id` Anthropic returned (new nullable `request_id`
column, V233), and Job Runs' failed-call list shows it under the message as `Request <id>`, the reference Anthropic
support asks for. The ID is kept out of `error_message`, so Job Runs' error grouping is unchanged. The sync
evaluation log line, aurora, Ask turns and briefing gloss calls all record it, and a failed Sky Eval run's message
ends with `(request <id>)` when the failure carried one.
