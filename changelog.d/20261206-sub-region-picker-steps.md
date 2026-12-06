### Refactor — SubRegionPicker.jsx's long component becomes named parts and steps

The sub-region picker's row, chip and region markup moved into small named components in `SubRegionPickerParts.jsx`, and its branchy decisions (what a tap does, whether a row is blocked, the row classes) moved into pure functions in `subRegionPickerModel.js`. No visible change, and the ESLint suppression baseline falls by four (368 to 364 on main as of this change).
