### Changed — Coming up: the code that builds a sky event's entry has its own class

No behaviour change. The sky half of `ComingUpAssembler` (meteor showers, supermoons, equinoxes and
solstices, noctilucent clouds, solar and lunar eclipses, and the unrecognised-type fallback) moved
into `SkyEntryEnricher`. Last of three splits of that class, which is now a short list of steps. New
tests pin every sky type's figures, rows, stripped meta keys and score notes.
