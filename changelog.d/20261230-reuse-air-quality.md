### Changed — air quality is no longer refetched when nothing new can be there

Each forecast cycle asked Open-Meteo for air quality at every grid cell, although the models behind it
publish only a few times a day. A cycle now keeps what an earlier one fetched and reuses it only when
neither of those two models has published a newer run since (with half an hour's grace), and never after
12 hours. If Open-Meteo cannot say when they last ran, everything is fetched as before. Weather forecasts
are fetched as before.
