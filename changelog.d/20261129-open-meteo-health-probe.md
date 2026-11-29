### Fixed — The Open-Meteo health check says why it is down

The Open-Meteo health check no longer sends a request while the app is cooling off from a refusal, and says so instead of reporting a bare failure. When the check does fail it now logs Open-Meteo's own reason and counts its request in the daily usage figure.
