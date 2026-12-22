### Added — Haiku 5.5 (thinking) can be chosen for the near-term and far-term batches

Haiku 5.5 with and without thinking share one API model id, so a batch result alone cannot say which was asked for.
Each forecast batch now records the models it requested (`forecast_batch.request_models`, migration V240), and its
results, failures and cost are filed under the one actually used. With that in place Run Config offers Haiku 5.5
(thinking) for Batch Near-Term and Batch Far-Term, and for no other run type. Nothing changes until it is selected.
