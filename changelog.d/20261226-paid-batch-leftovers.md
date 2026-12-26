### Fixed — leftover faults around paid batches and Ask event names

A weekly sky-rating batch whose results could never be collected stayed "running" for ever. It is now retried for two
days, then marked failed with the reason. In an admin region batch, a failure sending the coastal half no longer hides
the inland half that had already been sent and paid for. If a batch is sent but cannot be saved, the admin is told not
to submit it again. Ask no longer changes which name it shows for an event after a restart.
