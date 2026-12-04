### Security — cross-spawn moves past GHSA-w3gc-668g-rf8f

The frontend's lockfile resolves `cross-spawn` to 7.1.2, outside the range of the new high-severity advisory (command injection on Windows) that turned `npm audit` red on every build. Dev tooling only; nothing ships to the browser.
