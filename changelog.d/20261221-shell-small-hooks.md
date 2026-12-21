### Refactor — WindowFirstShell's small hooks move to their own files

The pending-slow timer, the screen report to App, the two lifts to App and the shell's six page-level memos moved into `usePendingSlow`, `useScreenReport`, `useLiftToApp` and `useShellDerivations` under `frontend/src/hooks/`, with no visible change. The shell sheds 23 counted lines (1,581 to 1,558) and the suppression sum stays at 327.
