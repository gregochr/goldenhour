### Refactor — AskThreadContext's long methods become named steps

The two long, branchy pick-line methods in `AskThreadContext` (the solar and the night line an earlier Ask pick is
re-joined into) are cut into small named steps, with the same text out and no behaviour change. The code-metrics budget
falls by three (247 to 244 on main as of this change).
