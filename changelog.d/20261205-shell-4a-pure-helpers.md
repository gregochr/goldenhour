### Refactor — the one screen's shell sheds its pure helpers

The shell's Ask and route lookup tables, the pure bodies of seven of its memoised values and the Ask dock's loading stand-in moved out of `WindowFirstShell.jsx` into `utils/shellTables.js`, `utils/shellDerivations.js` and `components/shell/AskDockFallback.jsx`. Nothing visible changes: the same hooks, effects, dependency arrays and chunks stay where they were.
