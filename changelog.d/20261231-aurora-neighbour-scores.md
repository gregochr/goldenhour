### Fixed — a place Claude left out of an aurora reply no longer takes its neighbour's score

When Claude's aurora reply missed a place from the middle of the list, that place could be given the stars
and summary of the next one, and nothing showed it. It is now marked as not assessed, so the refresh before
dark counts it as unscored and the raw reply is kept for checking. A place whose name Claude only reworded
still keeps its score when the reply is complete.
