### Refactor — planSearch.js's long functions become named steps

`buildSearchGroups` and `topWindowFor` in `frontend/src/utils/planSearch.js` are now short orchestrators over small named row and figure builders in the same file (window, region, area, location and Your places rows). Search results, their order and their wording are unchanged.
