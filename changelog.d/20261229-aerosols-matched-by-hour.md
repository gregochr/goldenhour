### Fixed — dust and haze readings are taken at the right hour

Weather and air quality are fetched separately, and each list of hours starts at midnight UTC on the day it was
asked for. A run that crossed midnight between the two could read PM2.5, dust and haze from 24 hours away, and those
readings feed the ratings. They are now matched by the hour itself. If the air quality data does not have that hour,
the reading is left empty.
