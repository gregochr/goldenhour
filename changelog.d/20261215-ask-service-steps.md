### Refactor — AskService's long methods become named steps

`AskService.ask` is split into named private steps (the Ready match, the typed-cache read, the reservation and the engine response), and the can't-answer builder takes one `Asked` record instead of eight parameters, with no change in behaviour. This retires four code-metrics findings (222 to 218 on main as of this change).
