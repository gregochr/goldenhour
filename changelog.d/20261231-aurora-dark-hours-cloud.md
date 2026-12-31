### Fixed — Aurora cloud is judged over the night, not the hours just after scoring

Aurora scoring looked at cloud for the current hour and the next six, whenever it ran. A heads-up scored in the
morning therefore judged tonight on daytime cloud, which decided which places were stood down as overcast and the
cloud figure the ratings were made from. It now reads the dark hours of the night being scored: from dusk (or from
now, if the night has started) to dawn. A live "conditions now" alert still looks about six hours ahead, but stops
at dawn. A longer December night gives places more chances of a clear hour, so fewer are stood down and more are
rated.

Not included: scores made earlier in the day are not refreshed before dark, so they still rest on the forecast as it
stood when they were made.
