### Changed — Ask PhotoCast's Claude engine is split into smaller pieces

`ClaudeAskEngine` keeps the conversation loop and its cost guards. The facts it states about a
question's windows moved to `QuestionWindows`, and answering one tool call moved to `AskToolCalls`.
Nothing behaves differently: the requests sent to Claude are the same, byte for byte.
