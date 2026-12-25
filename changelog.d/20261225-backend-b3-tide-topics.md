### Changed — the king and spring tide topics share one support class

The code the two tide hot topics both use (finding a day's tidal slot, the events still ahead, the run rows, the
alignment sentence and the expanded card) is now in `TideTopicSupport`, and the spring strategy builds one day's card
in one method. Two private methods that nothing called are gone (their reasoning is now class documentation), and
with them the lowered coverage floor the spring strategy had. No behaviour change.
