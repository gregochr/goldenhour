// The controls guard's allowlist (docs/engineering/ui-controls-plan.md §3). One entry per file and rule with the
// count the tree has today; the guard fails when a count rises OR falls, so a fix must lower its entry in the same
// change. A reason starting `Uk:` names the phase that removes the entry; the guard fails once the current phase
// reaches k. A reason with no such prefix is principled and stays for good.

/** The phase this change belongs to. Bumped by each phase's PR (U1 ... U4). */
export const CURRENT_PHASE = 'U3';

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
components/shared/BrandLockup.jsx                  | css-font-under-9     | 1 | U4: font (sizes under 9px move onto the type tokens)
index.css                                          | css-font-under-9     | 39 | U4: font (sizes under 9px move onto the type tokens)
components/NlcSightingBanner.css                   | css-radius-off-token | 2 | U4: radius (radii move onto the radius tokens)
index.css                                          | css-radius-off-token | 115 | U4: radius (radii move onto the radius tokens); +3 are the place panel's var(--side-radius) (9px = --r-ctl), which mapPlacePanelCascade.test.jsx pins, added in #1996; +2 are the Ask dock's input and send button (var(--side-radius, 12px): 9px on a mouse-only laptop, today's 12px = --r-panel everywhere else), P3
index.css                                          | css-pointer-coarse   | 1 | principled: the heat strip's .wf-hc-hit hit areas, the one coarse-pointer block the guard allows (WindowFirstHeatStripLabelInName.test.jsx reads it)
`;

export const ALLOWLIST = parseTable(TABLE);
