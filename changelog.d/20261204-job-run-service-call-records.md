### Engineering — API call logging takes named records instead of 13-parameter calls

`JobRunService`'s twelve `logApiCall`, `logAnthropicApiCall`, `logBatchResult` and `logMeteredApiCall` overloads, which took nine to thirteen positional parameters, are replaced by five methods over four small records (`HttpExchange`, `CallOutcome`, `ModelUsage`, `TargetEvent`). Every caller and test is updated, and the unused legacy `logApiCall` overload that took a model, target date and target type is removed. No behaviour change: the same columns and the same costs reach `api_call_log`.
