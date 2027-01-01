### Feature — a hidden second look at low cloud two and three days ahead

- A new setting, `photocast.low-cloud-blend.further-mode`, **off by default**. Set to `record`, the app notes what a
  mix of four weather models says about low cloud towards the sun for forecasts two and three days ahead, beside the
  figure it uses now. No rating, message or page changes.
- It only does so when the forecast hour is at least 51 hours away.
- With `mode` set to `record` or `rescue`, forecasts two or more days ahead are no longer recorded using the one-day
  numbers. The record now also keeps the mix's figures for the hours before sunrise or sunset and for the cloud upwind.
