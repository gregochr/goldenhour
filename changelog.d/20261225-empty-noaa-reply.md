### Fixed — an empty reply from NOAA no longer ends an aurora alert

NOAA's space weather service can answer with a well-formed reply that holds nothing (an empty list,
or one with its columns renamed). The app took that as "all quiet": a standing aurora alert was
cleared, then announced and paid for again when the next good reply arrived, and the southern
viewline vanished. Such a reply to the Kp readings, the Kp forecast or the aurora oval (OVATION)
is now treated like a failed one: the last good value stays and a warning is logged. A reply that
really shows a quiet sky still ends the alert, and an empty list of NOAA alerts is still normal.
