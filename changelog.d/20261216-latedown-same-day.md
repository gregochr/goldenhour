### Tooling — Same-day mode for the late-downgrade script

- The late-downgrade measurement script can now compare an earlier same-day run with the run served at the event, as the same-day plan sets out; it is measurement only and nothing changes in production.
- When sunrise pairs fail the count gates on their own, same-day mode now computes the verdict, the subsets, the sensitivities, the splits and the CSV from sunset pairs only, so the population matches the "sunsets only" label.
- The overwrite-subset reading of S_O now applies the 5% dropped-draw rule and a missing point estimate, as the primary verdict does, and names which of them stopped it reading as positive.
