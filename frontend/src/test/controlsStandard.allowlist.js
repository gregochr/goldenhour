// The controls guard's allowlist (docs/engineering/ui-controls-plan.md §3). One entry per file and rule with the
// count the tree has today; the guard fails when a count rises OR falls, so a fix must lower its entry in the same
// change. A reason starting `Uk:` or `Fk:` names the phase that removes the entry; the guard fails once the current
// phase reaches it (the U series, the controls standard, then the F series, the Fell restyle). A reason with no such
// prefix is principled and stays for good.

/** The phase this change belongs to. Bumped by each phase's PR (U1 ... U6, then F2c, F3 ...: the F number only). */
export const CURRENT_PHASE = 'F3';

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
components/runs/JobRunPanel.jsx                    | arrow-go             | 1 | a time range, "start → end"
components/runs/day/DayDateBar.jsx                 | arrow-go             | 1 | keyboard hint "← → to step": the arrows name keys, not a destination
components/skyeval/LaneCards.jsx                   | arrow-go             | 3 | a change, "before → after" percentages in the Sky Eval table
components/skyeval/VersionCompare.jsx              | arrow-go             | 2 | a change, "before → after" percentages in the version compare
utils/travelDays.js                                | arrow-go             | 2 | a date range, "Mon → Wed"
index.css                                          | css-radius-off-token | 12 | principled, data marks whose radius is part of a drawn shape and not a control or surface: swatches (.wf-hstrip-sw, .wf-cu-coin-swatch, 2px), the day-range bar, the aurora bar (1.5px, a few px tall), the search highlight mark; and the four var(--side-radius) reads (.wf-place-actions .wf-btn, .wf-fav.wf-fav--icon, .wf-ask-in-field, .wf-ask-in-go), which resolve to --r-ctl on the place panel and the Ask dock (--side-radius: var(--r-ctl); the phone fallback is --r-ctl or --r-panel; mapPlacePanelCascade and askDockScaleCascade pin it); and the three drawn shapes of the small rating mark .wf-rmark (the Worth it lit end, and the Standout's plate and inner; lit-end-labels-plan.md)
map.css                                            | css-radius-off-token | 6 | principled, data marks in the map's own sheet whose 2px radius is part of the drawn shape: the peek's drag handle, the window panel and legend swatches, the window tick; and the two em shapes of the place label's mark, the Maybe sliver and the lit end (.wf-plabel-mark; lit-end-labels-plan.md)
index.css                                          | colour-literal       | 3 | principled, no literal: the one [data-night='aurora'] rule re-points three rating tokens at their aurora greens (each a var() of a theme-block token), which the scanner counts as token declarations outside @theme; night-words-plan.md N2
index.css                                          | css-pointer-coarse  | 1 | principled: the heat strip's .wf-hc-hit hit areas, the one coarse-pointer block the guard allows (WindowFirstHeatStripLabelInName.test.jsx reads it)
map.css                                            | css-font-9           | 1 | principled, the one 9px site that cannot take 10px: the Leaflet attribution (third-party chrome, tested at 9px)
components/data/Chips.jsx                          | jsx-radius-named-off-scale | 1 | principled, data mark: a 2px-radius colour swatch (8-10px square) in a legend or row, a drawn key whose corner is its shape, not a control or surface
components/runs/cost/CostChangeTable.jsx           | jsx-radius-named-off-scale | 2 | principled, data mark: a 2px-radius colour swatch (8-10px square) in a legend or row, a drawn key whose corner is its shape, not a control or surface
components/runs/cost/RunsCostView.jsx              | jsx-radius-named-off-scale | 1 | principled, data mark: a 2px-radius colour swatch (8-10px square) in a legend or row, a drawn key whose corner is its shape, not a control or surface
components/runs/day/PromptTestRuns.jsx             | jsx-radius-named-off-scale | 1 | principled, data mark: a 2px-radius colour swatch (8-10px square) in a legend or row, a drawn key whose corner is its shape, not a control or surface
components/DispositionBreakdown.jsx                | jsx-radius-off-token | 1 | principled, data mark: a 2px-radius colour swatch (8-10px square) in a legend or row, a drawn key whose corner is its shape, not a control or surface
components/runs/day/DayRunList.jsx                 | jsx-radius-off-token | 1 | principled, data mark: a 2px-radius colour swatch (8-10px square) in a legend or row, a drawn key whose corner is its shape, not a control or surface
components/scheduler/day/DayControls.jsx           | jsx-radius-off-token | 1 | principled, data mark: a 2px-radius colour swatch (8-10px square) in a legend or row, a drawn key whose corner is its shape, not a control or surface
components/skyeval/parts.jsx                       | jsx-radius-off-token | 2 | principled, data mark: the model swatch's 2px corner and the 6px-tall bar track's 3px corner are the shape of a drawn mark, not a control or surface
components/traveldays/TravelDaysCalendar.jsx       | jsx-radius-off-token | 1 | principled, data mark: the 3px-radius legend swatch (12px square) for a day type
utils/appearance.js                                | prefers-color-scheme | 1 | principled, the one reader of the system scheme: the store's matchMedia query (the boot script in index.html is the other, outside src)
utils/warnings.js                                  | colour-literal       | 10 | principled, the Met Office's published warning colours (red, amber, yellow, and the green of a clear day): a fixed national scale, not the app's palette
utils/warnings.js                                  | tw-palette-colour    | 3 | principled, the Met Office warning chips' text ink (white on red, black on amber and yellow), set against the published fills above
utils/heatFieldKernel.js                           | colour-literal       | 2 | principled, an alpha mask: the '#fff' fill and stroke of the clip mask's coastline, only its alpha is read, so it is not a colour on screen
`;

export const ALLOWLIST = parseTable(TABLE);
