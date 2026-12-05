### Refactor — heatField.js split into its kernel, masks, contours and drawing modules

The heat field's canvas code is split by job into `heatFieldKernel.js`, `heatFieldMasks.js`, `heatFieldContours.js` and `heatFieldDraw.js` (code-quality plan, Phase 3). `heatField.js` still exports everything it did; no visible change.
