### Refactor — BriefingVerdictEvaluator's long methods become named steps

`buildFlags` is split into surface, sky and tide flag steps, and the tide highlights, combined tide label and region summary text move into the package-private `BriefingVerdictText`, which the evaluator delegates to. Every verdict, flag, tide highlight and summary string is unchanged, and the three Checkstyle metrics findings on the class are removed, so the budget sum falls by three (260 to 257 on main as of this change).
