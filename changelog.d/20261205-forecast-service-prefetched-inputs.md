### Refactor — ForecastService takes its prefetched inputs as one value

`fetchWeatherAndTriage`'s 8-, 9- and 10-argument forms become one form taking a `PrefetchedInputs` record (prefetched weather, cloud cache, tide snapshot, inversion profiles); the 6-argument form is unchanged. No behaviour change; the metrics budget falls by three.
