### Fixed — the last small server faults

One almanac event with no type no longer fails the whole Coming up feed: it is left out, with a log
line, and the rest is served. (No source produces one today.) The maps in that feed are now written
in key order, so the same feed gets the same ETag after a restart. When an admin's region batch is
sent in two halves and only one is accepted, the answer says which half was not sent and Start a run
says it when next opened. Two methods only tests called are gone, and the backend review notes and the README's
Docker section are corrected.
