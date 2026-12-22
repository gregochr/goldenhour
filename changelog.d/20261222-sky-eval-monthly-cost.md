### Added — the Sky Eval shows what each model would cost a month

Each model in the Sky Eval now has an estimate of what it would cost a month on the near-term and on the
far-term lane, in the All models table, on the lane cards and in "Compared with". The estimate takes the lane's
own logged sky-rating calls, scales their tokens by how much the model used on the same eval runs, and prices
them at today's batch rates, so a manual run's higher price or an old stored cost never distorts it. A missing
figure shows a dash, with the reason and the model to run beside the lane's model. The cost multiple is gone.

A refused, truncated or unreadable reply no longer fails a whole manual eval run: it counts as a non-pass, at
its real tokens, as it already did on the weekly batch run.
