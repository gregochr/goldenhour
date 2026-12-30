### Fixed — places keep their rating when the air-quality fetch fails

If Open-Meteo's air-quality service failed while the weather forecast arrived, the affected places were
left without a rating. They are now rated on the forecast alone, with the haze and dust readings recorded as
missing rather than as zero.
