### Docs — a reviewed plan for splitting App.jsx and WindowFirstShell.jsx

`docs/engineering/shell-app-split-plan.md` plans how the last two frontend hotspots in the code-quality programme come
apart. It sets out ten `App.jsx` steps and about seventeen `WindowFirstShell.jsx` steps, each one a pure refactor. It
fixes what must stay in the shell (the close list, the Back layers, the order of the layout effects and document
listeners) and the rules each step follows. Two rounds of adversarial review are folded in. The last cut for each file
is written later, in its own docs PR, from a measured prototype; if a file cannot reach the lint limits without worse
code, that PR asks for an amendment then. `code-quality-plan.md` §5 points to it.
