### Engineering — Batch results: the forecast result loop becomes a ForecastBatchPass

The 240-line forecast branch of the batch result processor is now an inner `ForecastBatchPass` with named steps (failed result, stop-reason rejection, custom-id parse and routing, location lookup, parse and sink, stream failure, completion), plus a small token-totals holder. Every log line, failure row and write is unchanged and in the same order; no behaviour change.
