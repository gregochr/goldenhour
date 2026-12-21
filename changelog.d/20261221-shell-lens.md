### Refactor — the lens moves out of the shell into hooks and a ShellLensBar component

The lens bar, its sticky sentinel, the plan-conflict verdict and its action, the past-week state and the reserve now live in `useShellLens`, `useShellLensPlan` and `components/shell/ShellLensBar.jsx`, with no visible change. The shell file sheds 42 counted lines (1,392 to 1,350); the suppression sum is unchanged (325 on main as of this change).
