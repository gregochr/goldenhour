### Fixed — Dependency-Check gate: kotlin-stdlib-common 1.9.10 via okio 3.6.0

The daily OWASP Dependency-Check scan has failed since 30 November, when the time-boxed suppression for
CVE-2026-53914 (CVSS 9.8) expired. The only jar it flagged was `kotlin-stdlib-common` 1.9.10, which arrived
solely through `okhttp` 4.12.1, then `okio` 3.6.0, then `okio-jvm`; every other Kotlin jar is 2.4.21 from the
Boot BOM and is not flagged. `okio` is now pinned directly at 3.18.2, which depends on `kotlin-stdlib` alone,
so the flagged jar is gone from the tree and the expired suppression is deleted rather than renewed. The
`okhttp` pin comment is corrected too: Boot 4.2.0's BOM manages no okhttp, so the pin simply lifts the SDK's
4.12.0 to 4.12.1. The NVD API key problem is separate and is not addressed here.
