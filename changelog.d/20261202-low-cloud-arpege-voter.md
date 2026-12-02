### Changed — low-cloud study votes with ARPEGE Europe instead of AROME France

The low-cloud disagreement study's first fetch stopped because AROME France's domain ends near 55N, so one northern coordinate failed a whole multi-coordinate request. Before any outcome data was fetched, `ml_models.json` swapped the voter for Météo-France's ARPEGE Europe (`meteofrance_arpege_europe`, runs at 0, 6, 12 and 18, about 3.8 h latency, 102 h horizon), which covers all of the UK. ICON-EU and GFS still vote; scripts read voters from the JSON roles only.
