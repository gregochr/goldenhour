### Feature — forecasts two and three days ahead can now use the mix of four weather models

- `photocast.low-cloud-blend.further-mode` gains two values, `two-days` and `two-and-three-days`. It is still
  **off by default**, so nothing changes until it is switched on.
- When it is on, every ordinary sky forecast that far ahead uses the mix's low cloud towards the sun, both to decide
  whether to rate it and in what Claude is told. Some places will gain stars and some will lose them.
- If the mix is not available, the usual figure is used. A failed request is retried the same way, but is never ruled
  out just because the mix has gone.
- The app now records whether the mix was used, and the usual figure for the point further towards the sun. The
  cloud checking report lists mixed forecasts on their own, split by how many days ahead they were.
