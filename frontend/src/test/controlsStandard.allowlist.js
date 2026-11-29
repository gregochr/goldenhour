// The controls guard's allowlist (docs/engineering/ui-controls-plan.md §3). One entry per file and rule with the
// count the tree has today; the guard fails when a count rises OR falls, so a fix must lower its entry in the same
// change. A reason starting `Uk:` names the phase that removes the entry; the guard fails once the current phase
// reaches k. A reason with no such prefix is principled and stays for good.

/** The phase this change belongs to. Bumped by each phase's PR (U1 ... U6). */
export const CURRENT_PHASE = 'U5';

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
components/ask/AskContextChips.jsx                 | close-glyph          | 1 | chip remove, C5: removing a chip is part of the chip pattern, not a close
components/ask/AskInputRow.jsx                     | close-glyph          | 1 | chip remove, C5: removing a chip is part of the chip pattern, not a close
components/data/DataTools.jsx                      | close-glyph          | 1 | field clear: the search box's clear-text mark, not a surface close
components/skyeval/FixturesTab.jsx                 | close-glyph          | 1 | data mark: the legend "✕ = failed calls" for the run-summary marker
components/subregions/SubRegionPicker.jsx          | close-glyph          | 1 | chip remove, C5: removes a chosen sub-region chip, not a close
utils/skyEval.js                                   | close-glyph          | 1 | data mark: the failed-call count marker in a run summary ("✕3")
utils/movement.js                                  | disclosure-glyph     | 2 | data mark: delta, the ▲0.6 / ▼0.6 change marker is data, not disclosure
components/WindowFirstHeatStrip.jsx                | arrow-go             | 1 | a range, the legend's "poor → worth it"
components/runs/JobRunPanel.jsx                    | arrow-go             | 1 | a time range, "start → end"
components/runs/day/DayDateBar.jsx                 | arrow-go             | 1 | keyboard hint "← → to step": the arrows name keys, not a destination
components/skyeval/LaneCards.jsx                   | arrow-go             | 3 | a change, "before → after" percentages in the Sky Eval table
components/skyeval/VersionCompare.jsx              | arrow-go             | 2 | a change, "before → after" percentages in the version compare
utils/travelDays.js                                | arrow-go             | 2 | a date range, "Mon → Wed"
index.css                                          | css-radius-off-token | 21 | principled, data marks whose radius is part of a drawn shape and not a control or surface: swatches (.wf-lane-sw, .wf-hstrip-sw, .wf-win-panel-swatch, .wf-legend-swatch, .wf-cu-legend-swatch, .wf-cu-coin-swatch, 1-2px), the spread well and its bars (.wf-hc-hist, .wf-hc-hist i), the tide-strip and timeline current-day and high-water ticks (.wf-tl-day, .wf-tl-d, .wf-tl-hw, .wf-topic-strip-sheet underlines, 1px), the peek's drag handle, the window tick, the day-range bar, the aurora bar (1-2px, a few px tall), the search highlight mark; and the four var(--side-radius) reads (.wf-place-actions .wf-btn, .wf-fav.wf-fav--icon, .wf-ask-in-field, .wf-ask-in-go), which resolve to --r-ctl on the place panel and the Ask dock (--side-radius: var(--r-ctl); the phone fallback is --r-ctl or --r-panel; mapPlacePanelCascade and askDockScaleCascade pin it)
index.css                                          | css-pointer-coarse  | 1 | principled: the heat strip's .wf-hc-hit hit areas, the one coarse-pointer block the guard allows (WindowFirstHeatStripLabelInName.test.jsx reads it)
components/DispositionBreakdown.jsx                 | jsx-font-off-scale   | 3 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/DispositionBreakdown.jsx                 | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/ManageView.jsx                           | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/Pagination.jsx                           | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/SchedulerView.jsx                        | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/TideManagementView.jsx                   | jsx-font-off-scale   | 7 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/WaitlistManagementView.jsx               | jsx-font-off-scale   | 6 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/data/Chips.jsx                           | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/data/DataGrid.jsx                        | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/data/KvList.jsx                          | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/data/PanelShell.jsx                      | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/data/Segmented.jsx                       | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/locations/DrivePointField.jsx            | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/locations/LocationAddForm.jsx            | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/locations/LocationFailureBox.jsx         | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/locations/LocationFormParts.jsx          | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/locations/LocationListPane.jsx           | jsx-font-off-scale   | 5 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/locations/LocationPanel.jsx              | jsx-font-off-scale   | 3 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/locations/LocationTidesSection.jsx       | jsx-font-off-scale   | 3 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/regions/RegionListPane.jsx               | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/regions/RegionPanel.jsx                  | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/CycleBatches.jsx                    | jsx-font-off-scale   | 5 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/CyclePanel.jsx                      | jsx-font-off-scale   | 5 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/CyclePhases.jsx                     | jsx-font-off-scale   | 7 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/JobRunPanel.jsx                     | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/JobRunSections.jsx                  | jsx-font-off-scale   | 11 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/RunsHeader.jsx                      | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/RunsLiveStrip.jsx                   | jsx-font-off-scale   | 6 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/RunsLiveStrip.jsx                   | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/runs/RunsViewState.jsx                   | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/RunsViewTabs.jsx                    | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/StartRunPanel.jsx                   | jsx-font-off-scale   | 5 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/StartRunScope.jsx                   | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/cost/CostChangeTable.jsx            | jsx-font-off-scale   | 33 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/cost/DailySpendChart.jsx            | jsx-font-off-scale   | 5 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/cost/RunsCostView.jsx               | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/day/DayCalendar.jsx                 | jsx-font-off-scale   | 6 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/day/DayDateBar.jsx                  | jsx-font-off-scale   | 6 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/day/DayRunList.jsx                  | jsx-font-off-scale   | 12 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/day/DayRunList.jsx                  | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/runs/day/DayStrip.jsx                    | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/day/DaySummary.jsx                  | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/day/DaySummary.jsx                  | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/runs/day/ExternalCallsTable.jsx          | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/day/PromptTestRuns.jsx              | jsx-font-off-scale   | 7 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/day/RunsDayView.jsx                 | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/runs/timing/DurationHistogram.jsx        | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/timing/ReadyByCard.jsx              | jsx-font-off-scale   | 7 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/timing/RunsTimingView.jsx           | jsx-font-off-scale   | 3 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/timing/RunsTimingView.jsx           | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/runs/timing/SlowerScatter.jsx            | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/runs/timing/SunsetPlanner.jsx            | jsx-font-off-scale   | 8 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/AllJobsTab.jsx                 | jsx-font-off-scale   | 5 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/CronTimesEditor.jsx            | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/JobActions.jsx                 | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/JobNextFires.jsx               | jsx-font-off-scale   | 7 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/JobPanelSections.jsx           | jsx-font-off-scale   | 16 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/JobSchedule.jsx                | jsx-font-off-scale   | 3 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/SchedulerJobPanel.jsx          | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/SchedulerTabs.jsx              | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/SunOffsetField.jsx             | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/UnroutableLocationsSection.jsx | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/day/DayControls.jsx            | jsx-font-off-scale   | 3 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/day/DayControls.jsx            | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/scheduler/day/DayJobsTab.jsx             | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/day/DayLists.jsx               | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/day/DayMarks.jsx               | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/day/DayPicture.jsx             | jsx-font-off-scale   | 7 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/scheduler/day/DayTooltip.jsx             | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/AccuracyChart.jsx                | jsx-font-off-scale   | 6 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/AllModelsTable.jsx               | jsx-font-off-scale   | 11 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/FixtureHistory.jsx               | jsx-font-off-scale   | 6 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/FixturesTab.jsx                  | jsx-font-off-scale   | 12 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/LaneCards.jsx                    | jsx-font-off-scale   | 12 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/LaneCards.jsx                    | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/skyeval/RunCheckPanel.jsx                | jsx-font-off-scale   | 7 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/RunsTab.jsx                      | jsx-font-off-scale   | 15 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/SkyEvalView.jsx                  | jsx-font-off-scale   | 5 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/VersionCompare.jsx               | jsx-font-off-scale   | 12 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/parts.jsx                        | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/skyeval/parts.jsx                        | jsx-radius-off-token | 2 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/subregions/SubRegionPicker.jsx           | jsx-radius-off-token | 1 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/subregions/SubRegionSaveConfirm.jsx      | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/subregions/SubRegionStepCard.jsx         | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/tides/TideStatsPanel.jsx                 | jsx-font-off-scale   | 5 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/traveldays/TravelAddPanel.jsx            | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/traveldays/TravelDaysCalendar.jsx        | jsx-font-off-scale   | 8 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/traveldays/TravelDaysCalendar.jsx        | jsx-radius-off-token | 2 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/traveldays/TravelDaysListPane.jsx        | jsx-font-off-scale   | 2 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/traveldays/TravelRangePanel.jsx          | jsx-font-off-scale   | 3 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/users/UserListPane.jsx                   | jsx-font-off-scale   | 4 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/users/UserReaderPanel.jsx                | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
components/users/userFormClasses.js                 | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
utils/travelDays.js                                 | jsx-font-off-scale   | 1 | U6: Operations (and its shared utils) still carry arbitrary text sizes; U6 moves them onto the named scale
utils/travelDays.js                                 | jsx-radius-off-token | 2 | U6: Operations arbitrary radii; U6 moves them onto the scale or judges them as drawn data marks
components/shared/BrandLockup.jsx                   | jsx-font-off-scale   | 1 | uppercase mono badge: the phone masthead tagline's 9px (sm: and up it is text-kicker); 10px would widen the lockup on a 360px phone
components/shared/MastheadLight.jsx                 | jsx-radius-off-token | 2 | principled, data mark: the masthead light bar is a drawn 2px-tall (4px on sm) bar whose 2px radius is its shape, not a control or surface
`;

export const ALLOWLIST = parseTable(TABLE);
