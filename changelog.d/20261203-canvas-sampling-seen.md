### Fixed — canvas sampling CS1 counted no outcome ratings

`cs1.py` read the outcome rating's `seen` column as a yes/no flag, but it is a tag (COLOUR, MIST, INVERSION, FLAT) or empty, so every rating was dropped. A rating now counts whenever it has a star, and the tag is shown as a label only.
