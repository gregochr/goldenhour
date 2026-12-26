### Internal — the map's Filters panel split into its pieces

`FiltersPopover` keeps the chip and panel plumbing; the rows are in `FiltersRows`, the chip in `FiltersChip`, the two
"Clear" focus hand-offs in `useClearFocus`, and the drive-time tiers in `utils/driveTimeTiers`. Nothing a reader sees
or hears changes.
