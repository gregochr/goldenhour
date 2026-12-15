### Refactor — BatchCachePrimer's long methods become named steps

`BatchCachePrimer.primeInternal` is split into named steps (collecting the prefixes, submitting the primers, marking the unended ones, picking the warmed prefixes); behaviour is unchanged. The code-metrics budget falls by 3 (235 to 232 on main as of this change).
