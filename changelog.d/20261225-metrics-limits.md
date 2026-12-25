### Changed — two code-metrics limits are loosened, and nothing already over a limit may now grow

Two backend limits counted things nobody can remove, so they are looser now. File length counts code lines only, not
comments or blank lines (the hard Checkstyle gate makes Javadoc compulsory, and the old rule then counted it): the
limit stays 500. Fan-out no longer counts annotations or `java.*` types: the limit stays 25. A third change is in the
same direction: a `switch` counts as one decision, so a switch used as a table no longer breaks the branch limit of 12.
The findings fall from 208 to 146 with no source change.

34 of the 146 are kept for good in `backend/checkstyle-metrics-exemptions.json`, each with a reason and a ceiling; the
budget holds the other 112. Tighter than before: `checkstyle-metrics-sizes.json` records how big each of those is, so a
file or method already over a limit can no longer grow while its count stays the same.
