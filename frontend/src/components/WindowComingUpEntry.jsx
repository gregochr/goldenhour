import React, { Fragment } from 'react';
import PropTypes from 'prop-types';
import { TIDE_LIGHT_LOCKED_LABEL, TIDE_LIGHT_LOCKED_BODY } from './shared/ProUpsell.jsx';
import { TideLightLockedSketch } from './map/TideUpsell.jsx';
import ComingUpOutsideDoor from './subregions/ComingUpOutsideDoor.jsx';
import WindowComingUpWarning from './WindowComingUpWarning.jsx';
import GuideLink, { GuideWhy } from './guide/GuideLink.jsx';
import WatchDateControl from './WatchDateControl.jsx';
import BookmarkMark from './shared/BookmarkMark.jsx';
import Chevron from './shared/Chevron.jsx';
import { coincidenceLineGlyph } from '../utils/comingUpGlyphs.js';

const TIDE_RUN_TYPES = ['spring-tide', 'king-tide'];

/**
 * True for a tide-run card: hosted by the run itself, or by a supermoon that absorbed it (the merged
 * card still carries the run's high-water rows, and its coincidence lines name the run's type).
 */
function isTideRunEntry(entry) {
  return TIDE_RUN_TYPES.includes(entry.type)
    || (entry.coincidence ?? []).some((line) => TIDE_RUN_TYPES.includes(line.type));
}

/**
 * The tide run's lead figure, `+1.9 m vs avg`, from the served {@code tide.delta} (the sparkline that used to draw it is
 * gone). A negative delta reads with a true minus sign.
 *
 * @param {?{delta: number}} tide the served tide figures, or null
 * @returns {?string}
 */
export function tideDeltaText(tide) {
  if (!tide || typeof tide.delta !== 'number') return null;
  const sign = tide.delta > 0 ? '+' : tide.delta < 0 ? '−' : '';
  return `${sign}${Math.abs(tide.delta).toFixed(1)} m vs avg`;
}

/**
 * The per-day door row of a short multi-day map-door entry. Lead word and caption are plain text beside a group of chip
 * buttons named by the lead word. One short caption stays while any day is dimmed (a future day with no forecast yet) or
 * outlined (a near miss beside a tide run); a day that has gone is dimmed too but is not news.
 */
function DayChips({ entry, onShowOnMap }) {
  const { dayChips, doorNoun, action } = entry;
  // The kind decides only the subject filter: coastal sends the SEASCAPE type, dark-sky the Bortle
  // toggle, and plan (every spot) neither.
  const coastal = action.kind === 'coastal-spots';
  const darkSky = action.kind === 'dark-sky-spots';
  const noun = doorNoun.toLowerCase();
  // marks is null on every chip of an unmerged entry and an array on every chip of a merged one.
  const marked = dayChips.some((chip) => Boolean(chip.marks));
  const future = dayChips.filter((chip) => !chip.gone);
  const anyDimmed = future.some((chip) => !chip.live);
  const hasShoulder = dayChips.some((chip) => chip.shoulder);
  // One chip is a one-day entry: "by day" would read oddly, so the lead is the bare door name.
  const leadText = dayChips.length === 1 ? doorNoun : `${doorNoun} by day`;
  const noteText = [
    anyDimmed ? 'dimmed · no forecast yet' : null,
    hasShoulder ? 'outlined · just short of spring' : null,
  ].filter(Boolean).join(' — ');
  // A DOM id from an entry id like `spring-tide:2026-10-09:2026-10-14`.
  const leadId = `${entry.id.replace(/[^A-Za-z0-9_-]/g, '-')}-days-lead`;

  const open = (chip) => onShowOnMap({
    kind: 'further-ahead',
    filterAction: coastal ? 'SEASCAPE' : null,
    darkSky,
    // Names the day picked, so the crumb's headline says which day's map it is.
    label: `${entry.title} · ${chip.dateLabel}${chip.shoulder ? ' · just short of spring' : ''}`,
    date: chip.date,
  });

  // Label in name (WCAG 2.5.3): the name opens with the chip's visible run, in visible order. Today's
  // chip shows the word Today in place of the weekday, so its name says Today too. A chip draws its
  // month only when the run crosses into it (`monthWord`), so a marked chip with no month on screen
  // says "Sun 8, peak day, Nov": the month follows the marks, because the visible "Sun 8 peak" has
  // to be contiguous in the name. An unmarked chip keeps "Mon 9 Nov" (its visible "Mon 9" is a prefix).
  const nameOf = (chip) => {
    const full = chip.today ? chip.dateLabel.replace(/^\S+/, 'Today') : chip.dateLabel;
    // A merged entry names each served mark in order ("peak" as ", peak day" when it is the last, so
    // "peak" and the next mark stay contiguous as drawn: "peak full moon"); an unmerged one (marks
    // null) keeps the served-action-date peak.
    const peak = !chip.marks
      ? (chip.peak ? ', peak day' : '')
      : chip.marks.map((m, i) => (m.label === 'peak' && i === chip.marks.length - 1
        ? ', peak day' : `, ${m.label}`)).join('');
    // A shoulder is named by what it is: it is not one of the run's days.
    const nearMiss = chip.shoulder ? ', just short of spring size' : '';
    const monthLate = Boolean(peak) && !chip.monthWord;
    const label = monthLate ? full.replace(/ \S+$/, '') : full;
    const month = monthLate ? `, ${chip.dateLabel.split(' ').pop()}` : '';
    const dated = `${label}${peak}${month}${nearMiss}`;
    if (chip.gone) return `${dated} — gone`;
    if (!chip.live) return `${dated} — no forecast yet`;
    return `Show ${noun} for ${dated}`;
  };

  return (
    <div
      className="wf-cu-days"
      data-testid="coming-up-day-chips"
      data-marked={marked ? 'true' : undefined}
    >
      <span className="wf-cu-days-lead" id={leadId}>{leadText}</span>
      {' '}
      <div role="group" aria-labelledby={leadId} className="wf-cu-days-group">
        {dayChips.map((chip) => {
          // Unmerged: the served action date. Merged: only a served `peak` mark, in that mark's family.
          const peakMark = chip.marks ? chip.marks.find((m) => m.label === 'peak') : null;
          const isPeak = chip.marks ? Boolean(peakMark) : chip.peak;
          const third = !chip.marks
            ? [chip.monthWord, chip.peak ? 'peak' : null].filter(Boolean).join(' · ') : null;
          return (
            <button
              key={chip.date}
              type="button"
              className="wf-cu-day"
              disabled={!chip.live}
              aria-label={nameOf(chip)}
              onClick={chip.live ? () => open(chip) : undefined}
              data-testid="coming-up-day-chip"
              data-date={chip.date}
              data-peak={isPeak ? 'true' : 'false'}
              data-peak-family={peakMark ? peakMark.family : undefined}
              data-live={chip.live ? 'true' : 'false'}
              data-shoulder={chip.shoulder ? 'true' : undefined}
            >
              <span className="wf-cu-day-dow">{chip.today ? 'Today' : chip.dow}</span>
              {/* Separators: axe glues sibling text ("Sun8peak"); the button is a flex column, so they are not drawn. */}
              {' '}
              <span className="wf-cu-day-dn">{chip.day}</span>
              {' '}
              {(!chip.marks ? Boolean(third) : Boolean(chip.monthWord) || chip.marks.length > 0) && (
                <span className="wf-cu-day-sub" data-testid="coming-up-day-chip-sub">
                  {!chip.marks ? third : (
                    <>
                      {chip.monthWord && <span className="wf-cu-day-month">{chip.monthWord}</span>}
                      {chip.marks.map((m, i) => (
                        <Fragment key={`${m.label}-${i}`}>
                          {(i > 0 || chip.monthWord) && ' '}
                          <span className="wf-cu-day-mark" data-family={m.family}>{m.label}</span>
                        </Fragment>
                      ))}
                    </>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {noteText && (
        <>
          {' '}
          <span className="wf-cu-days-note" data-testid="coming-up-day-chips-note">{noteText}</span>
        </>
      )}
    </div>
  );
}

DayChips.propTypes = {
  entry: PropTypes.shape({
    id: PropTypes.string.isRequired,
    title: PropTypes.string.isRequired,
    doorNoun: PropTypes.string.isRequired,
    action: PropTypes.shape({ kind: PropTypes.string }).isRequired,
    dayChips: PropTypes.arrayOf(PropTypes.shape({
      date: PropTypes.string.isRequired,
      dow: PropTypes.string.isRequired,
      day: PropTypes.string.isRequired,
      monthWord: PropTypes.string,
      dateLabel: PropTypes.string.isRequired,
      today: PropTypes.bool.isRequired,
      gone: PropTypes.bool.isRequired,
      peak: PropTypes.bool.isRequired,
      marks: PropTypes.arrayOf(PropTypes.shape({
        label: PropTypes.string.isRequired,
        family: PropTypes.string.isRequired,
      })),
      shoulder: PropTypes.bool,
      live: PropTypes.bool.isRequired,
    })).isRequired,
  }).isRequired,
  onShowOnMap: PropTypes.func.isRequired,
};

/** The date in the row's first column: plain mono text, with a spoken "to" where the dash is drawn. */
function RowDate({ rail }) {
  if (!rail.isRange) return <span className="wf-cu-date" data-testid="coming-up-date">{rail.text}</span>;
  return (
    <span className="wf-cu-date" data-testid="coming-up-date">
      {rail.from}
      <span aria-hidden="true">{'–'}</span>
      <span className="sr-only">{' to '}</span>
      {rail.to}
    </span>
  );
}

RowDate.propTypes = {
  rail: PropTypes.shape({
    text: PropTypes.string.isRequired,
    from: PropTypes.string,
    to: PropTypes.string,
    isRange: PropTypes.bool.isRequired,
  }).isRequired,
};

/** A DOM id from an entry id like `spring-tide:2026-10-09:2026-10-14`. */
export function entryPanelId(entryId) {
  return `${entryId.replace(/[^A-Za-z0-9_-]/g, '-')}-panel`;
}

/**
 * One Further ahead entry: a one-line row that is itself the button, and the panel it opens
 * ({@code docs/engineering/strip-back-plan.md}, SB3). Everything shown is decided in
 * {@code utils/comingUpFeed.js}'s {@code buildEntryView}; this component only places it.
 *
 * <h2>The row is the button</h2>
 *
 * <p>{@code <button class="wf-cu-row" aria-expanded aria-controls>} with NO {@code aria-label}: its name is computed
 * from its content (the date, "watching," for a watched entry, the title, the tags, the metric), so the visible words
 * are the name (WCAG 2.5.3) and a screen reader reads what a sighted reader sees. A button holds phrasing content only,
 * so everything in it is a {@code span}; separators are real spaces or {@code sr-only} commas, which axe and the
 * accessible-name algorithm both need. The chevron is decorative.
 *
 * <h2>The opened panel, in order</h2>
 *
 * <ol>
 *   <li>{@code in N days} and one or two sentences (the served {@code prose}, else {@code detail}).</li>
 *   <li>The facts line: every served fact in served order joined with {@code " · "}, led by {@code +1.9 m vs avg} on a
 *       tide run (from {@code tide.delta}); the Lite locked row and the "How tide entries work" {@code ?} stay with it.</li>
 *   <li>The coincidence lines, one each.</li>
 *   <li>The per-day chips (the doors) with one short caption, or the single action door, or the withheld note.</li>
 *   <li>The S5b-2 line for a Lite reader outside their picks.</li>
 *   <li>Watch this date (the only place it appears).</li>
 * </ol>
 *
 * <p>A Met Office warning keeps its chip, "Raised from" and the Met Office attribution (the licence) drawn closed
 * as well as open, so it is rendered by {@code WindowComingUpWarning} beside the row rather than inside the panel.
 *
 * @param {object}   props
 * @param {object}   props.entry       a view from {@code buildEntryView}
 * @param {function} props.onGoToPlan  takes the reader up to This week and moves focus there, given a date
 * @param {function} props.onShowOnMap opens the map view for a {@code kind:'further-ahead'} handoff object
 * @param {boolean}  [props.open]      whether the panel is shown (default false)
 * @param {boolean}  [props.watched]   whether the reader watches this entry (the bookmark mark and "watching,")
 * @param {?function} [props.onToggleOpen] the row's press; the pane owns the state
 * @param {?string[]} [props.watchedKeys] the stored watches bound to THIS entry (the pane's one-home rule)
 * @param {?Array<object>} [props.locations] the client roster, which names places in a warning's Includes line
 * @param {?function(object, (string|number|null)): void} [props.onShowWarningOnMap] opens the map with a warning's
 *        places picked out
 * @param {?function} [props.onWatchChange] called when the Watch control actually changed the reader's dates
 * @param {?string} [props.outsideLine] the S5b-2 line, or null (always null for Pro, Admin and an unshaped body)
 * @param {?object} [props.outsideDoor] the S5b-2 sub-regions door this entry carries, or null
 */
export default function WindowComingUpEntry({
  entry, onGoToPlan, onShowOnMap, outsideLine = null, outsideDoor = null, open = false, watched = false,
  onToggleOpen = undefined, watchedKeys = undefined, onWatchChange = undefined, locations = undefined,
  onShowWarningOnMap = undefined, todayStr = undefined,
}) {
  const { rail } = entry;
  const panelId = entryPanelId(entry.id);
  const isTideRun = isTideRunEntry(entry);
  const delta = tideDeltaText(entry.tide);
  const lead = entry.prose || entry.detail;
  const className = [
    'wf-cu-ent',
    entry.isForecast ? 'wf-cu-ent-fc' : null,
    entry.isNew ? 'wf-cu-ent-fresh' : null,
    watched ? 'wf-cu-ent-watched' : null,
  ].filter(Boolean).join(' ');

  /** The one destination a single-action entry's quiet button can carry (dispatches on the served kind). */
  const handleAction = () => {
    if (entry.action.kind === 'plan') {
      onGoToPlan(entry.action.date);
    } else if (entry.action.kind === 'coastal-spots') {
      onShowOnMap({
        kind: 'further-ahead', filterAction: 'SEASCAPE', label: entry.title, date: entry.action.date,
      });
    } else if (entry.action.kind === 'dark-sky-spots') {
      onShowOnMap({
        kind: 'further-ahead', darkSky: true, label: entry.title, date: entry.action.date,
      });
    }
  };

  let door = null;
  if (!entry.warning) {
    if (entry.dayChips) {
      door = <DayChips entry={entry} onShowOnMap={onShowOnMap} />;
    } else if (entry.actionWithheld) {
      door = (
        <span className="wf-cu-action wf-cu-action-withheld" data-testid="coming-up-action" data-withheld="true">
          {entry.actionNote}
        </span>
      );
    } else if (entry.interactive) {
      door = (
        <button type="button" className="wf-cu-action" data-testid="coming-up-action" onClick={handleAction}>
          {entry.action.label}
        </button>
      );
    } else {
      door = <span className="wf-cu-action" data-testid="coming-up-action">{entry.action.label}</span>;
    }
  }

  const panel = open && !entry.warning && (
    <>
      <p className="wf-cu-lead">
        {rail.countdown && <span className="wf-cu-cd" data-testid="coming-up-countdown">{rail.countdown}</span>}
        {rail.countdown && lead ? ' ' : null}
        {lead && <span className="wf-cu-prose" data-testid="coming-up-prose">{lead}</span>}
      </p>

      {(delta || entry.facts.length > 0 || entry.lightRowsWithheld === true) && (
        <div className="wf-cu-facts" data-testid="coming-up-facts">
          <p className="wf-cu-facts-line">
            {delta && <span className="wf-cu-fact wf-cu-fact-delta" data-testid="coming-up-tide-delta">{delta}</span>}
            {entry.facts.flatMap((fact, i) => [
              delta || i > 0 ? ' · ' : null,
              // Index-keyed: the list is server-ordered and fixed per render, so position is the stable identity.
              <span key={`${entry.id}:fact:${i}`} className="wf-cu-fact" data-testid="coming-up-fact">
                {fact.segments.flatMap((segment, j) => [
                  j > 0 ? ' ' : null,
                  <span key={`${j}:${segment.text}`} data-tone={segment.tone}>{segment.text}</span>,
                ])}
              </span>,
            ])}
          </p>
          {/* The Lite locked row (coming-up-tide-light-locked-row-plan.md): where Pro's sunrise and sunset
              high-water rows sit. Gated on the wire flag alone, never on the client role, so a stale session still
              draws the gap honestly. Static: the sentence IS the worded upsell. */}
          {entry.lightRowsWithheld === true && (
            <span className="wf-cu-locked" data-testid="coming-up-tide-light-locked">
              <span className="wf-cu-locked-label" data-testid="coming-up-tide-light-locked-label">
                {TIDE_LIGHT_LOCKED_LABEL}
              </span>
              {' '}
              <span className="wf-lens-pro" data-testid="coming-up-tide-light-locked-pill">Pro</span>
              {' '}
              <TideLightLockedSketch />
              {' '}
              <span className="wf-cu-locked-body" data-testid="coming-up-tide-light-locked-body">
                {TIDE_LIGHT_LOCKED_BODY}
              </span>
              <GuideWhy section="furtherAheadTides" />
            </span>
          )}
          {isTideRun && <GuideLink section="furtherAheadTides" label="How tide entries work" />}
        </div>
      )}

      {entry.coincidence && entry.coincidence.length > 0 && (
        <div className="wf-cu-coin" data-testid="coming-up-coincidence">
          {entry.coincidence.map((line, i) => {
            const coinGlyph = coincidenceLineGlyph(line);
            return (
              <p
                key={`${entry.id}:coin:${i}`}
                className="wf-cu-coin-line"
                data-family={line.family}
                data-testid="coming-up-coincidence-line"
              >
                <span className="wf-cu-coin-swatch" aria-hidden="true" />
                {coinGlyph && (
                  <span className="wf-cu-gi wf-cu-gi-sm" aria-hidden="true" data-testid="coming-up-coincidence-glyph">
                    {coinGlyph}
                  </span>
                )}
                <span className="wf-cu-coin-name">{line.name}</span>
                {' '}
                <span className="wf-cu-coin-facts" data-testid="coming-up-coincidence-facts">
                  {line.factsLabel}
                </span>
              </p>
            );
          })}
        </div>
      )}

      {door}

      {outsideLine && (
        <p className="wf-cu-outside" data-testid="coming-up-outside-line">
          <span className="wf-cu-outside-dot" aria-hidden="true" />
          {outsideLine}
        </p>
      )}

      <WatchDateControl entry={entry} watchedKeys={watchedKeys} onWatchChange={onWatchChange} />
    </>
  );

  return (
    // `data-entry-id` is the scroll-to-entry anchor: the lanes' jump button queries this attribute directly rather than
    // reaching for a real DOM `id`, so a run of numeric almanac ids can never collide with another element's.
    <div
      className={className}
      role="listitem"
      data-testid="coming-up-entry"
      data-type={entry.type}
      data-family={entry.family}
      data-entry-id={entry.id}
      data-open={open ? 'true' : 'false'}
      data-watched={watched ? 'true' : undefined}
    >
      <button
        type="button"
        className="wf-cu-row"
        data-testid="coming-up-row"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggleOpen}
      >
        <RowDate rail={rail} />
        <span className="sr-only">{', '}</span>
        <span className="wf-cu-main" data-testid="coming-up-main">
          {watched && (
            <>
              <BookmarkMark className="wf-cu-watchmark" />
              <span className="sr-only">watching, </span>
            </>
          )}
          <span className="wf-cu-nm" data-testid="coming-up-title">{entry.title}</span>
          <span className="wf-cu-tags" data-testid="coming-up-tags">
            {entry.isNew && (
              <>
                {' '}
                <span className="wf-cu-new" data-testid="coming-up-new-flag">New</span>
              </>
            )}
            {entry.inNext4Days && (
              <>
                {' '}
                <span className="wf-cu-next4" data-testid="coming-up-tag-next4">In next 4 days</span>
              </>
            )}
            {entry.superlative && (
              <>
                {' '}
                <span className="wf-cu-superlative" data-testid="coming-up-superlative">{entry.superlative}</span>
              </>
            )}
            {entry.lightRowsWithheld === true && (
              <>
                {' '}
                <span className="wf-lens-pro" data-testid="coming-up-pro-mark">Pro</span>
              </>
            )}
          </span>
        </span>
        {entry.metric && (
          <>
            {' '}
            <span className="wf-cu-metric" data-testid="coming-up-metric">{entry.metric}</span>
          </>
        )}
        <Chevron open={open} className="wf-cu-chev" />
      </button>

      {/* A warning keeps its chip, "Raised from" and the Met Office attribution drawn closed as well as open (the licence
          and the style guide); the full text sits in the panel it controls, so the warning owns the panel. */}
      {entry.warning ? (
        <WindowComingUpWarning
          entry={entry}
          open={open}
          panelId={panelId}
          onGoToPlan={onGoToPlan}
          locations={locations}
          onShowWarningOnMap={onShowWarningOnMap}
          todayStr={todayStr}
        />
      ) : (
        <div id={panelId} className="wf-cu-panel" data-testid="coming-up-panel" hidden={!open}>
          {panel}
        </div>
      )}

      {/* The sub-regions door (S5b-2): outside the panel, so a closed row's door is still there, and it carries the
          line in its own note while the row is closed (open, the panel shows the line itself), so the door is always explained. */}
      {outsideDoor && (
        <ComingUpOutsideDoor
          subject={outsideDoor.subject}
          count={outsideDoor.count}
          zeroPicks={outsideDoor.zeroPicks}
          note={open ? null : outsideLine}
        />
      )}
    </div>
  );
}

WindowComingUpEntry.propTypes = {
  entry: PropTypes.shape({
    id: PropTypes.string.isRequired,
    type: PropTypes.string,
    family: PropTypes.string.isRequired,
    isForecast: PropTypes.bool.isRequired,
    rail: PropTypes.shape({
      dow: PropTypes.string,
      day: PropTypes.string.isRequired,
      month: PropTypes.string.isRequired,
      text: PropTypes.string.isRequired,
      from: PropTypes.string,
      to: PropTypes.string,
      isRange: PropTypes.bool.isRequired,
      countdown: PropTypes.string,
    }).isRequired,
    title: PropTypes.string.isRequired,
    superlative: PropTypes.string,
    metric: PropTypes.string,
    prose: PropTypes.string,
    detail: PropTypes.string,
    facts: PropTypes.arrayOf(PropTypes.shape({
      segments: PropTypes.arrayOf(PropTypes.shape({
        text: PropTypes.string.isRequired,
        tone: PropTypes.oneOf(['base', 'strong', 'accent']).isRequired,
      })).isRequired,
    })).isRequired,
    action: PropTypes.shape({
      label: PropTypes.string.isRequired,
      kind: PropTypes.string,
      date: PropTypes.string,
    }).isRequired,
    interactive: PropTypes.bool.isRequired,
    // A Met Office warning entry only: the polled warning the card is drawn from (W3b).
    warning: PropTypes.object,
    actionWithheld: PropTypes.bool,
    actionNote: PropTypes.string,
    dayChips: PropTypes.arrayOf(PropTypes.shape({
      date: PropTypes.string.isRequired,
      dow: PropTypes.string.isRequired,
      day: PropTypes.string.isRequired,
      monthWord: PropTypes.string,
      dateLabel: PropTypes.string.isRequired,
      today: PropTypes.bool.isRequired,
      gone: PropTypes.bool.isRequired,
      peak: PropTypes.bool.isRequired,
      marks: PropTypes.arrayOf(PropTypes.shape({
        label: PropTypes.string.isRequired,
        family: PropTypes.string.isRequired,
      })),
      live: PropTypes.bool.isRequired,
    })),
    doorNoun: PropTypes.string,
    tide: PropTypes.shape({
      range: PropTypes.number.isRequired,
      delta: PropTypes.number.isRequired,
      phase: PropTypes.oneOf(['HW', 'LW']).isRequired,
    }),
    coincidence: PropTypes.arrayOf(PropTypes.shape({
      family: PropTypes.string.isRequired,
      name: PropTypes.string.isRequired,
      factsLabel: PropTypes.string.isRequired,
    })),
    isNew: PropTypes.bool.isRequired,
    inNext4Days: PropTypes.bool,
    lightRowsWithheld: PropTypes.bool,
  }).isRequired,
  onGoToPlan: PropTypes.func.isRequired,
  onShowOnMap: PropTypes.func.isRequired,
  /** The S5b-2 line, or null (always null for Pro, Admin and an unshaped body). */
  outsideLine: PropTypes.string,
  /** Whether the panel is shown. */
  open: PropTypes.bool,
  /** Whether the reader watches this entry: the bookmark mark and the spoken "watching,". */
  watched: PropTypes.bool,
  /** The row's press. */
  onToggleOpen: PropTypes.func,
  watchedKeys: PropTypes.arrayOf(PropTypes.string),
  onWatchChange: PropTypes.func,
  locations: PropTypes.arrayOf(PropTypes.object),
  onShowWarningOnMap: PropTypes.func,
  todayStr: PropTypes.string,
  /** The S5b-2 sub-regions door this entry carries, or null. */
  outsideDoor: PropTypes.shape({
    subject: PropTypes.oneOf(['coastal', 'darkSky']).isRequired,
    count: PropTypes.number.isRequired,
    zeroPicks: PropTypes.bool.isRequired,
  }),
};
