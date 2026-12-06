### Refactor — CloudVerificationBucket's long method becomes named steps

The factory that averages a group of verified pairs is split into named steps: a small tally for each mean and one step for the rating bands. Behaviour is unchanged, and the code-metrics budget falls by three (272 to 269 on main as of this change).
