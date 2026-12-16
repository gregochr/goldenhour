### Changed — compact object headers

The backend JVM now starts with `-XX:+UseCompactObjectHeaders` (JEP 519, a product option in JDK 25), which shrinks every
object's header and so the heap. The flag is in the backend image's `ENTRYPOINT`, and the unit tests and PIT run with it too.
