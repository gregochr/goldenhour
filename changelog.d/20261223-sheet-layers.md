### Refactor — the sheet layers and the sheet handoff leave the shell (W11b)

`WindowFirstShell`'s sheet state and `openSheetLayer` are now `useSheetLayers`, and the Map callout's handoff into the
four-day sheet is `useLocationSheetHandoff`. No behaviour change.
