// The controls guard's allowlist (docs/engineering/ui-controls-plan.md §3). One entry per file and rule with the
// count the tree has today; the guard fails when a count rises OR falls, so a fix must lower its entry in the same
// change. A reason starting `Uk:` names the phase that removes the entry; the guard fails once the current phase
// reaches k. A reason with no such prefix is principled and stays for good.

/** The phase this change belongs to. Bumped by each phase's PR (U1 ... U4). */
export const CURRENT_PHASE = 'U1';

/**
 * Parse the table: one entry per line, four ` | `-separated fields (file, rule, count, reason). Blank lines are
 * skipped. A malformed line throws, so a typo cannot silently drop an entry.
 */
export function parseTable(table) {
  return table
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const fields = line.split(' | ');
      if (fields.length !== 4) throw new Error(`Malformed allowlist line: ${line}`);
      const [file, rule, count, reason] = fields.map((f) => f.trim());
      const n = Number(count);
      if (!Number.isInteger(n)) throw new Error(`Malformed allowlist count: ${line}`);
      return { file, rule, count: n, reason };
    });
}

// file | rule | count | reason
const TABLE = String.raw`
components/AuroraBanner.jsx                        | close-glyph          | 2 | U2: close (becomes CloseButton)
components/BottomSheet.jsx                         | close-glyph          | 1 | U2: close (becomes CloseButton)
components/LiteAuroraBanner.jsx                    | close-glyph          | 1 | U2: close (becomes CloseButton)
components/MapScreen.jsx                           | close-glyph          | 1 | U2: close (becomes CloseButton)
components/MapView.jsx                             | close-glyph          | 2 | U2: close (becomes CloseButton)
components/NlcSightingBanner.jsx                   | close-glyph          | 1 | U2: close (becomes CloseButton)
components/ScreenNote.jsx                          | close-glyph          | 1 | U2: close (becomes CloseButton)
components/UserSettingsModal.jsx                   | close-glyph          | 1 | U2: close (becomes CloseButton)
components/YourPlacesRow.jsx                       | close-glyph          | 1 | U2: close (becomes CloseButton)
components/ask/AskContextChips.jsx                 | close-glyph          | 1 | chip remove, C5: removing a chip is part of the chip pattern, not a close
components/ask/AskDock.jsx                         | close-glyph          | 1 | U2: close (becomes CloseButton)
components/ask/AskInputRow.jsx                     | close-glyph          | 1 | chip remove, C5: removing a chip is part of the chip pattern, not a close
components/data/DataTools.jsx                      | close-glyph          | 1 | field clear: the search box's clear-text mark, not a surface close
components/data/PanelShell.jsx                     | close-glyph          | 1 | U2: close (becomes CloseButton)
components/guide/GuidePanel.jsx                    | close-glyph          | 1 | U2: close (becomes CloseButton)
components/map/MapCallout.jsx                      | close-glyph          | 1 | U2: close (becomes CloseButton)
components/map/MapPeekAsk.jsx                      | close-glyph          | 1 | U2: close (becomes CloseButton)
components/map/MapPlacePanel.jsx                   | close-glyph          | 1 | U2: close (becomes CloseButton); the docked place panel's close, new in #1996 (its .wf-place-close is sized by the panel's own --side-ctl-h)
components/map/MapRegionPanel.jsx                  | close-glyph          | 1 | U2: close (becomes CloseButton)
components/map/MapWindowPanel.jsx                  | close-glyph          | 1 | U2: close (becomes CloseButton)
components/shared/UndoToast.jsx                    | close-glyph          | 1 | U2: close (becomes CloseButton)
components/skyeval/FixturesTab.jsx                 | close-glyph          | 1 | data mark: the legend "✕ = failed calls" for the run-summary marker
components/subregions/SubRegionPicker.jsx          | close-glyph          | 1 | chip remove, C5: removes a chosen sub-region chip, not a close
utils/skyEval.js                                   | close-glyph          | 1 | data mark: the failed-call count marker in a run summary ("✕3")
components/AreaSheet.jsx                           | close-text           | 1 | U2: close (a text Close button, becomes CloseButton or a labelled footer button decided in U2)
components/AuroraBanner.jsx                        | close-text           | 1 | U3: disclosure (a "Close ▴" toggle that collapses the banner, not a close)
components/LocationFourDaySheet.jsx                | close-text           | 1 | U2: close (a text Close button, becomes CloseButton or a labelled footer button decided in U2)
components/RunProgressPanel.jsx                    | close-text           | 1 | U2: close (Dismiss ends a run state, may stay a labelled quiet button; decided in U2)
components/UserManagementView.jsx                  | close-text           | 1 | U2: close (a text Close button, becomes CloseButton or a labelled footer button decided in U2)
components/WindowSpotSheet.jsx                     | close-text           | 1 | U2: close (a text Close button, becomes CloseButton or a labelled footer button decided in U2)
components/map/MapInfoPanel.jsx                    | close-text           | 1 | U2: close (a text Close button, becomes CloseButton or a labelled footer button decided in U2)
components/shared/ChunkErrorBoundary.jsx           | close-text           | 1 | U2: close (Dismiss ends an error state, may stay a labelled quiet button; decided in U2)
components/skyeval/RunCheckPanel.jsx               | close-text           | 1 | U2: close (a text Close button, becomes CloseButton or a labelled footer button decided in U2)
components/subregions/SubRegionSettingsSection.jsx | close-text           | 2 | U2: close (a text Close button, becomes CloseButton or a labelled footer button decided in U2)
components/users/LiteLimitButton.jsx               | close-text           | 1 | U2: close (a text Close button, becomes CloseButton or a labelled footer button decided in U2)
components/AuroraBanner.jsx                        | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron)
components/DispositionBreakdown.jsx                | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron)
components/LocationFourDaySheet.jsx                | disclosure-glyph     | 2 | U3: disclosure (mixed ▲/▾)
components/MapView.jsx                             | disclosure-glyph     | 2 | U3: disclosure (menu carets, become shared/Caret)
components/WindowComingUpEntry.jsx                 | disclosure-glyph     | 2 | U3: disclosure (the "Open ▴" words go with it)
components/WindowFirstHeatStrip.jsx                | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron)
components/data/Chips.jsx                          | disclosure-glyph     | 4 | U3: sort glyph (▲/▼ select options) and disclosure (▾ caret)
components/data/DataGrid.jsx                       | disclosure-glyph     | 4 | U3: sort glyph (▲/▼ header) and disclosure (▾/▸ tree rows)
components/map/FiltersPopover.jsx                  | disclosure-glyph     | 1 | U3: disclosure (menu caret, becomes shared/Caret)
components/map/MapBestBetWhy.jsx                   | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron)
components/map/MapLegendPanel.jsx                  | disclosure-glyph     | 1 | U3: disclosure (menu caret, becomes shared/Caret)
components/map/MapPeekAsk.jsx                      | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron)
components/map/MapPlaceBody.jsx                    | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron); moved here from MapCallout.jsx when #1996 split the place card into the docked panel
components/map/MapRegionPanel.jsx                  | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron)
components/map/MapTideStrip.jsx                    | disclosure-glyph     | 2 | U3: disclosure (the "Open ▴" words go with it)
components/map/MapTopicStrip.jsx                   | disclosure-glyph     | 4 | U3: disclosure (the "Open ▴" words go with it)
components/map/OutcomeAdminList.jsx                | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron)
components/map/RegionsJump.jsx                     | disclosure-glyph     | 1 | U3: disclosure (menu caret, becomes shared/Caret)
components/map/WindowControl.jsx                   | disclosure-glyph     | 1 | U3: disclosure (menu caret, becomes shared/Caret)
components/runs/JobRunSections.jsx                 | disclosure-glyph     | 4 | U3: disclosure (▾/▸ tree rows) and sort glyph (▲/▼)
components/runs/day/DayDateBar.jsx                 | disclosure-glyph     | 1 | U3: disclosure (menu caret, becomes shared/Caret)
components/scheduler/JobNextFires.jsx              | disclosure-glyph     | 2 | U3: disclosure (becomes shared/Chevron)
utils/movement.js                                  | disclosure-glyph     | 2 | data mark: delta, the ▲0.6 / ▼0.6 change marker is data, not disclosure
components/AreaSheet.jsx                           | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/AuroraBanner.jsx                        | arrow-go             | 4 | U3: arrow (navigation, becomes ›)
components/LocationFourDaySheet.jsx                | arrow-go             | 2 | U3: arrow (navigation, becomes ›)
components/WindowFirstHeatStrip.jsx                | arrow-go             | 2 | U3: arrow (one of the two is the legend's "poor → worth it" range, which stays)
components/WindowFirstLensBar.jsx                  | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/WindowFirstShell.jsx                    | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/WindowGlanceLanes.jsx                   | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/WindowSpotCard.jsx                      | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/runs/JobRunPanel.jsx                    | arrow-go             | 1 | a time range, "start → end"
components/runs/day/DayDateBar.jsx                 | arrow-go             | 1 | keyboard hint "← → to step": the arrows name keys, not a destination
components/runs/day/DayRunList.jsx                 | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/scheduler/JobPanelSections.jsx          | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/scheduler/SunOffsetField.jsx            | arrow-go             | 2 | U3: arrow (navigation, becomes ›)
components/scheduler/day/DayControls.jsx           | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/scheduler/day/DayLists.jsx              | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/skyeval/LaneCards.jsx                   | arrow-go             | 3 | a change, "before → after" percentages in the Sky Eval table
components/skyeval/RunsTab.jsx                     | arrow-go             | 1 | U3: arrow (navigation, becomes ›)
components/skyeval/VersionCompare.jsx              | arrow-go             | 2 | a change, "before → after" percentages in the version compare
utils/travelDays.js                                | arrow-go             | 2 | a date range, "Mon → Wed"
components/shared/BrandLockup.jsx                  | css-font-under-9     | 1 | U4: font (sizes under 9px move onto the type tokens)
index.css                                          | css-font-under-9     | 39 | U4: font (sizes under 9px move onto the type tokens)
components/NlcSightingBanner.css                   | css-radius-off-token | 3 | U4: radius (radii move onto the radius tokens)
index.css                                          | css-radius-off-token | 122 | U4: radius (radii move onto the radius tokens); +3 are the place panel's var(--side-radius) (9px = --r-ctl), which mapPlacePanelCascade.test.jsx pins, added in #1996; +2 are the Ask dock's input and send button (var(--side-radius, 12px): 9px on a mouse-only laptop, today's 12px = --r-panel everywhere else), P3
index.css                                          | css-pointer-coarse   | 2 | principled: the heat strip's .wf-hc-hit hit areas, the one coarse-pointer block the guard allows (WindowFirstHeatStripLabelInName.test.jsx reads it); the place panel's pointer: fine and not any-pointer: coarse block (34px targets for a mouse-only laptop, #1996)
`;

export const ALLOWLIST = parseTable(TABLE);
