### Removed — the unused bluebell exposure column

The last piece of the bluebell-only code has gone: a database column nothing had read since v2.48.0 (V263). Releases
before v2.48.0 can no longer start on a database that has this migration.
