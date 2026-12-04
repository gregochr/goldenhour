### Changed — failed Claude calls record Anthropic's error code

A failed Claude call's `error_type` in Job Runs now carries Anthropic's own error code after the status
(for example `anthropic_400_contract_spend_limit_reached`), so a spend limit or an organisation on hold no longer
reads as a bare `anthropic_400`. Ask turns and briefing gloss calls, which recorded no error type at all, now record
one too. The content-filter check reads the API's error message first, so it no longer depends on how the SDK words
the exception text.
