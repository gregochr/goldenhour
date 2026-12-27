### CI — the weekly security scan passes its own checks again

The weekly ZAP scan had failed every Monday since 30 November 2026, for two reasons.

The add-on it installs for the beta passive rules now comes from one pinned release file, checked against a
SHA-256 written in the workflow. Before, installing it by name also pulled in a newer shared library while ZAP
was running, and one script rule (100043, the Swagger secret detector) dropped out of the scan.

The pen-test stack now stays off outside services. It loads production's settings, so it had the real routing
key, and the made-up home location the scan saves was refused by the routing service and reported as a server
error. The routing, tide and GitHub keys are now blank, the Claude key is a dummy, and the typed Ask PhotoCast
allowance is zero. No endpoint is switched off and no exception was added.
