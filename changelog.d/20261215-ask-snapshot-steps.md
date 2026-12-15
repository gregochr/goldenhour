### Refactor — AskSnapshot's long methods become named steps

`AskSnapshot.Spread.of` and the snapshot's canonical constructor are split into small named steps; behaviour is unchanged. The code-metrics budget falls by 4 (226 to 222 on main as of this change).
