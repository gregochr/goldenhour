### Refactor — UserController's long methods become named steps

The admin user controller's `createUser` and the summary map it serves for every user are now short methods calling named steps: `anyBlank` and `parseRole` for the create and role-change requests, and `putAccountFields`, `putSubRegionFields` and `putVerificationFields` for the summary. Nothing visible changes. The Checkstyle code-metrics budget falls by 4 (313 to 309 on main as of this change): the cyclomatic and NPath findings on that file are gone.
