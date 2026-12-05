### Refactor — the heat strip's thumbnail painting moves into a hook

The heat strip's per-card thumbnail painting, the frames it leaves behind and the label placement pass now live in a `useHeatThumbFrames` hook, with the pure geometry and option-building helpers in `utils/heatThumbPaint.js`. The strip draws and behaves exactly as before.
