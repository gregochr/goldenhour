### Fixed — gaps in stored tides

- The 12-month tide backfill now asks for any week the stored tides do not fully cover. Before, one stored tide in a week was enough to skip it, so the days just before a place's first fetch stayed empty.
- A tide answer that stops early, or has a hole in it, now replaces only the days it covers. Stored days outside it are kept.
- Running the tide refresh again on the same day no longer buys the same week a second time.
- If a place's tide point moves more than 2 km and the new point gives no tides, the old point's upcoming tides are removed rather than shown for the new one.
