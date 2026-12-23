### Tests — the settings return-focus test can now fail

The App test for forgetting the masthead nudge's return address opened the second dialog from the ☰ menu, which
never consults that address. It now opens it from the Map's ⌂ with focus nowhere.
