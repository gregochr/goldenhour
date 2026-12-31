### Fixed — A newly served location field is no longer dropped by the app

The app rebuilt each place from `/api/locations` field by field, so a field the server added was silently
lost until the list was updated too. Each served row is now carried whole, with only the derived and
defaulted values written over it. Nothing a reader sees changes.
