### Fixed — one bad CI usage file no longer stops the test-spend figures

If GitHub no longer had one run's usage file, or a file held only the word `null`, the hourly check stopped there,
so later runs were not read and the testing spend shown was too low. That run is now set aside and the rest are
read. A run whose file cannot be read is listed with an unknown cost instead of being left out.
