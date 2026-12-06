### Refactor — AuroraOrchestrator's long methods become named steps

The daylight poll's long method is split into named steps, and the NOTIFY scoring (Bortle filter, cloud triage, the Claude call, 1★ for overcast) moves into a package-private class the orchestrator constructs. Behaviour is unchanged, and the code-metrics budget falls by three (284 to 281 on main as of this change).
