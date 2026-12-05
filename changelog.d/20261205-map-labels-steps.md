### Refactor — MapLabels.jsx's long functions become named steps

The map label layer's pure computation (the frame a paint builds, chip and region wording, the measure-then-place pass) moved into `utils/mapLabelLayout.js` and `utils/mapLabelPlacement.js`, and its component body split into hooks and small label components under `components/map/`. No visible change.
