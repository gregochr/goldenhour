### Fixed — the location form holds still while it is saving

- Adding or editing a location (Operations → Places → Locations): while the save is out the form can no longer be
  changed. Before, text typed during a save was lost when the form closed, or was taken as saved and never sent if
  only the other names failed.
- Save changes and Add location keep keyboard focus after a refusal.
- Leaving the tab while an add is out and coming back can no longer send the same place twice; the earlier add's
  answer no longer closes the new form or pulls you back from another tab, and the list picks the place up.
- A save of edits now gives up after 90 seconds and says the changes may have been saved. Cancel looks unusable
  while it is.
