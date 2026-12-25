### Changed — heat strip and spot-list builders split into smaller functions

Batch N5 of the frontend debt plan. The fold that builds each This week card and the builder behind every
place list are now named groups, with no change to what they return: the same keys in the same order, the
same absent keys and the same values. New tests pin the whole shape of a card and of a spot, and both files
leave the size and complexity baseline. Nothing is drawn differently.
