### Refactor — ClaudeAskEngine's long methods become named steps

The Claude tool loop's one long method now reads as small named steps: opening the loop and its prompt, the guards before a turn, the call, and the handling of a reply and its tool calls. Nothing changes in what Ask sends to Claude or returns, and the code-metrics budget falls by 4 (218 to 214 on main as of this change).
