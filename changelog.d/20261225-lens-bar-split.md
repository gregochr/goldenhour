### Refactor — the lens bar is split into its parts

`WindowFirstLensBar` now draws the override marks, the drive control, the rating floor and the verdict readout from four
small components in the same file, and clears its two size and complexity suppressions. Nothing drawn, announced or
pressable changes.
