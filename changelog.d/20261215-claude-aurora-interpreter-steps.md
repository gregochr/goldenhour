### Refactor — ClaudeAuroraInterpreter's long methods become named steps

`ClaudeAuroraInterpreter.buildUserMessage` is now a short sequence of named steps (trigger and time, alert level, Kp trend, Kp forecast, OVATION, solar wind, NOAA alerts, lunar conditions, location list), with no change to the prompt or any behaviour. The code-metrics budget falls from 232 to 229 on main as of this change.
