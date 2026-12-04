### Engineering — Ask: AskAnswerValidator.validate split into named steps

The Ask answer validator's one long `validate` method is now a short sequence of named steps (text cleaning, the events "none" check, the can't-answer, the turned-down and nothing-survives exits, and the BEST BET lead check), and its eight-parameter overload takes a small `ReadyContext` record instead. The checks run in the same order with the same discard reasons, so there is no behaviour change.
