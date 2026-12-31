### Changed — one catalogue of hot-topic kinds

What the app knows about each hot-topic kind (family, night, rarity, event, places, glance flags) now lives in one
enum, `TopicType`, in place of several hand-kept tables. Tests on both sides fail when a new kind is missing from a
list. Nothing a reader sees changes.
