### Changed — Sky Eval runs: three methods brought under their limits (A14)

The batch reconciler's orphan pass and closing report are their own methods, a scored reply is passed to the
stored-result writer as one `SkyEvalReply` record, and the metrics decorator passes one record to its logging
method. Behaviour is unchanged. New tests pin a reconciler tick over every mix of pending runs, the stored
result columns and the logged API call. The code-metrics budget falls from 16 findings to 12.
