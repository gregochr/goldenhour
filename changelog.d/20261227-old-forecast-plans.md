### Docs — old forecast plans relabelled, and the next cloud inversion step rechecked

`horizon-aware-freshness-plan.md` and `intraday-settled-refresh-plan.md` still read as unbuilt; both shipped in August. `trend-peak-reconstruction-plan.md` is withdrawn: it could not have fixed one of its two target days, and the forecast prompts it wanted to reconstruct have been stored since V164. No code change.

`inversion-v2-plan.md` gains a recheck of step 5b before it is built: corrections, a production count to take first, and a narrower rule for the owner to decide.
