### Tests — the map toolbar's order check now allows the hot-topic chips after Filters

The smoke spec "The map chrome at 768/1024/1440" asserted that Filters is the toolbar's last control, which stopped being true when the hot-topic chips became the toolbar's last items (Fell F5j T3): it only passed on days with no hot topic and went red on 22 December, when a king tide is served. It now asserts that Regions leads, no hot-topic chip comes before Filters, and only hot-topic chips follow it, and the overlap check includes the chips.
