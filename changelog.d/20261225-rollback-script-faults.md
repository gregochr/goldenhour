### Fixed — the manual rollback and the image ledger no longer fail silently

`rollback.sh` now pins the previous images as soon as the database is restored, and starts them only if the
restored schema version can be read and matches the manifest. Once the application containers are stopped, any
early exit says what state the database and the site are in and what to run next. Listing the rollback points
no longer stops at a manifest with a missing field. `record-deployed-images.sh` now records one container when
the other cannot be read, keeping the other's earlier entry, and shows its warnings.
