### Changed — smaller methods in the slot atmosphere write and the slot builder (no change in behaviour)

The slot atmosphere write now has one private method for each group of columns, and the build-wide
tide snapshot is loaded by the class that already reads the tides for a slot. Tests for what a second
write keeps and clears, and for every field of a built slot, were written against the old code first.
Three code-metrics findings are gone.
