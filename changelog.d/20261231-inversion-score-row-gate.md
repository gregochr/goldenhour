### Fixed — stray inversion scores are no longer stored for places that cannot have one

Claude is offered an inversion score field at every place, so a place too low or not overlooking
water could return one and have it saved to `forecast_score`. That row is now written only for
eligible places. You should see no change: the calculator's own reading normally overrides this
row. Rows already stored are left as they are.
