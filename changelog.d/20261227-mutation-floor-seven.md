### Tests — the weekly mutation run can now see five table tests

Five frontend test files loaded the module under test once per file, so Stryker could not tell which test reached its
constants and shard 7 scored under its floor. They now load it afresh for each test.
