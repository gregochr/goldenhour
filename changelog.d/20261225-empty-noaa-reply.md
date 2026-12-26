### Fixed — an empty reply from NOAA no longer ends an aurora alert

NOAA's space weather service can answer with a well-formed reply that holds nothing: an empty
list, a header row alone, or one with its columns renamed. The app took that as "all quiet": a
standing aurora alert was cleared, then announced and paid for again when the next good reply
arrived. Such a reply to the Kp readings, the Kp forecast or the aurora oval (OVATION) is now
treated like a failed one: the last good value stays and a warning is logged. So is a forecast
with nothing still to come, and an oval with no point for northern England's latitude.

Old values also run out now, which they never did before, in an outage either: the oval and the
southern viewline after 1 hour, the Kp readings after 6 hours, the Kp forecast after 24. An alert
that only an old oval was holding up then ends. A reply that really shows a quiet sky still ends
an alert at once, and an empty list of NOAA alerts is still normal.
If a feed has been dead past its limit and comes back with the storm still on, the alert is raised
and scored (and paid for) once more.
