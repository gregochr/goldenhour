### Fixed — fewer ways to start a paid run twice

- The server now runs one aurora forecast at a time and refuses (409) a Sky Eval check identical to one still running.
- In Operations, the aurora forecast and simulation dialogs no longer close on a press outside them while working, and
  the aurora run and Sky Eval check stay shown as running after you leave the screen and come back.
- A refused Sky Eval check says which model is busy.
- A double press or a held Enter sends one request. After a failed aurora run the night list stays on screen beside the error.
- Scheduler: Run now stays held after you leave the screen and come back, and the server refuses (409) a second run of
  the weekly Sky Eval job while it is running.
- While a JFDI or scheduled batch request is being built and sent, a second request for either is refused (409).
- Not yet refused: a Sky Eval batch, a forecast cycle or an aurora batch that has been sent and is still being worked on
  at Anthropic can be run again.
