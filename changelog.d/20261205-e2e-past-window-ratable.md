### Fixed — the E2E rating steps no longer fail just after sunrise or sunset

The smoke specs that rate a past window now step back to an earlier day (`stepIntoPastDay`), where every place is ratable, instead of stopping on today's window in the minutes after the first place's sunrise or sunset. Test helper only; no app change.
