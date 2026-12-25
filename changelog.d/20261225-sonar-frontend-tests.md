### Changed — test-only clean-up of SonarCloud findings

A test assertion that checked nothing now states what is true, two tests with no assertion have one,
the test scanners' slow patterns are rewritten to find the same things, and the Ask test harness no
longer exports a mutable variable. No product code changed.
