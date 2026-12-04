### Refactor — Open-Meteo's cool-off rules get their own class

The Open-Meteo client's refusal cool-off (when it starts, extends and ends) and its failure classifiers move into `OpenMeteoCoolOff` and `OpenMeteoFailures` (code-quality plan, Phase 4d PR A). Behaviour, log lines and the public API are unchanged; two Checkstyle budget rows go.
