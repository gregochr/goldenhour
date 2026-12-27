### Added — a size limit on what the app loads first

The frontend build check now fails when the compressed JavaScript or CSS of the first load passes its
ceiling, so growth has to be a deliberate choice. Tailwind also no longer scans the test files, which
takes about 1.5 KB off the stylesheet.
