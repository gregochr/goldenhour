### Changed — Anthropic SDK 3.17.0; stored Claude error messages hold the API's own message only

The Anthropic Java SDK moves from 3.15.0 to 3.17.0. From 3.17 the exception's `getMessage()` carries a bracketed suffix (error code, request ID, type), so stored failure messages now come from the API's own message (`EvaluationFailure.messageOf`). The request ID and error code stay in their own columns.
