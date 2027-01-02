### Changed — the web servers no longer run as root

The two web containers (the app and the public site) now run nginx as its own unprivileged user instead of root.
Nothing changes for a visitor: same address, same port, same pages. A CI check now builds both and runs them,
including the old-and-new mixes a half-finished deploy or a rollback could produce.
