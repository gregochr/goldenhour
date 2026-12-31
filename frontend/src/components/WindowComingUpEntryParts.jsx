import React, { Fragment } from 'react';
import PropTypes from 'prop-types';
import { TIDE_LIGHT_LOCKED_LABEL, TIDE_LIGHT_LOCKED_BODY } from './shared/ProUpsell.jsx';
import { TideLightLockedSketch } from './map/TideUpsell.jsx';
import GuideLink, { GuideWhy } from './guide/GuideLink.jsx';
import WatchDateControl from './WatchDateControl.jsx';
import BookmarkMark from './shared/BookmarkMark.jsx';
import Chevron from './shared/Chevron.jsx';
import FamilyTile from './shared/FamilyTile.jsx';
import ComingUpTideSparkline from './chart/ComingUpTideSparkline.jsx';
import { rangeBarHeight } from '../utils/comingUpFeed.js';
import { RangeAxis, RangeColumn } from './WindowComingUpRangeColumn.jsx';
import { almanacIconType } from '../utils/almanacIcons.js';
import TopicIcon from './map/TopicIcon.jsx';
import {
  actionRoute,
  dayChipHandoff,
  dayChipHasSub,
  dayChipName,
  dayChipPeak,
  dayChipsLeadId,
  dayChipsLeadText,
  dayChipsNoteText,
  doorKind,
  hasFactsBlock,
  sparklineDrawn,
} from './windowComingUpEntryModel.js';

/** The fields of a served day chip that the entry and its door row both declare. */
export const DAY_CHIP_FIELDS = {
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
};

/** One day chip's small third line: the month word and the served marks, or the unmerged `third` text. */
function DayChipSub({ chip, third }) {
  return (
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
  );
}

DayChipSub.propTypes = {
  chip: PropTypes.shape({
    monthWord: PropTypes.string,
    marks: PropTypes.arrayOf(PropTypes.shape({
      label: PropTypes.string.isRequired,
      family: PropTypes.string.isRequired,
    })),
  }).isRequired,
  third: PropTypes.string,
};

/** One day chip: a button named by its visible run, live only when the day has a forecast. */
function DayChip({ chip, noun, rangeScale, onOpen }) {
  const { peakMark, isPeak, third } = dayChipPeak(chip);
  return (
    <button
      type="button"
      className="wf-cu-day"
      disabled={!chip.live}
      aria-label={dayChipName(chip, noun, rangeScale)}
      onClick={chip.live ? () => onOpen(chip) : undefined}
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
      {dayChipHasSub(chip, third) && <DayChipSub chip={chip} third={third} />}
    </button>
  );
}

DayChip.propTypes = {
  chip: PropTypes.shape({
    date: PropTypes.string.isRequired,
    dow: PropTypes.string.isRequired,
    day: PropTypes.string.isRequired,
    today: PropTypes.bool.isRequired,
    shoulder: PropTypes.bool,
    live: PropTypes.bool.isRequired,
  }).isRequired,
  noun: PropTypes.string.isRequired,
  rangeScale: PropTypes.object,
  onOpen: PropTypes.func.isRequired,
};

/**
 * The per-day door row of a short multi-day map-door entry. Lead word and caption are plain text beside a group of chip
 * buttons named by the lead word. One short caption stays while any day is dimmed (a future day with no forecast yet) or
 * outlined (a near miss beside a tide run); a day that has gone is dimmed too but is not news.
 */
export function DayChips({ entry, onShowOnMap }) {
  const { dayChips, doorNoun, rangeScale, rangeAverage } = entry;
  const labelled = Boolean(rangeScale?.hasPercentiles);
  const averaged = Boolean(rangeScale) && rangeAverage !== null && rangeAverage !== undefined;
  const noun = doorNoun.toLowerCase();
  // marks is null on every chip of an unmerged entry and an array on every chip of a merged one.
  const marked = dayChips.some((chip) => Boolean(chip.marks));
  const noteText = dayChipsNoteText(dayChips);
  const leadId = dayChipsLeadId(entry.id);

  const note = noteText && (
    <span className="wf-cu-days-note" data-testid="coming-up-day-chips-note">{noteText}</span>
  );

  return (
    <>
      <div
        className="wf-cu-days"
        data-testid="coming-up-day-chips"
        data-marked={marked ? 'true' : undefined}
        data-ranged={rangeScale ? 'true' : undefined}
        data-labelled={labelled ? 'true' : undefined}
        data-avg={averaged ? 'true' : undefined}
        style={averaged ? { '--wf-cu-avg-h': `${rangeBarHeight(rangeAverage, rangeScale)}px` } : undefined}
      >
        <span className="wf-cu-days-lead" id={leadId}>{dayChipsLeadText(doorNoun, dayChips.length)}</span>
        {' '}
        <div role="group" aria-labelledby={leadId} className="wf-cu-days-group">
          {rangeScale && <RangeAxis averaged={averaged} />}
          {dayChips.map((chip) => {
            const button = (
              <DayChip
                key={chip.date}
                chip={chip}
                noun={noun}
                rangeScale={rangeScale}
                onOpen={(picked) => onShowOnMap(dayChipHandoff(entry, picked))}
              />
            );
            if (!rangeScale) return button;
            return (
              <RangeColumn
                key={chip.date}
                chip={chip}
                scale={rangeScale}
                average={rangeAverage}
                labelled={labelled}
              >
                {button}
              </RangeColumn>
            );
          })}
        </div>
        {note && !rangeScale && (
          <>
            {' '}
            {note}
          </>
        )}
      </div>
      {/* A ranged row's note sits under the row, outside it, so a wrapped note never inherits the row-centring padding. */}
      {note && rangeScale && (
        <>
          {' '}
          {note}
        </>
      )}
    </>
  );
}

DayChips.propTypes = {
  entry: PropTypes.shape({
    id: PropTypes.string.isRequired,
    title: PropTypes.string.isRequired,
    doorNoun: PropTypes.string.isRequired,
    action: PropTypes.shape({ kind: PropTypes.string }).isRequired,
    dayChips: PropTypes.arrayOf(PropTypes.shape({
      ...DAY_CHIP_FIELDS,
      rangeMetres: PropTypes.number,
      rangePeak: PropTypes.bool,
      rangePercentile: PropTypes.number,
      shoulder: PropTypes.bool,
    })).isRequired,
    rangeScale: PropTypes.shape({
      min: PropTypes.number.isRequired,
      max: PropTypes.number.isRequired,
      lo: PropTypes.number.isRequired,
      hi: PropTypes.number.isRequired,
      hasPercentiles: PropTypes.bool.isRequired,
    }),
    rangeAverage: PropTypes.number,
  }).isRequired,
  onShowOnMap: PropTypes.func.isRequired,
};

/** The date in the row's first column: plain mono text, with a spoken "to" where the dash is drawn. */
export function RowDate({ rail }) {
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

/** The tags after the title: New, In next 4 days, the superlative and the Lite Pro mark, each with its leading space. */
export function RowTags({ entry }) {
  return (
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
  );
}

RowTags.propTypes = {
  entry: PropTypes.shape({
    isNew: PropTypes.bool.isRequired,
    inNext4Days: PropTypes.bool,
    superlative: PropTypes.string,
    lightRowsWithheld: PropTypes.bool,
  }).isRequired,
};

/**
 * The row: the whole line is the button, with no aria-label, so its name is its content. Everything in it is a span,
 * and the chevron is decorative.
 */
export function EntryRow({ entry, panelId, open, watched, onToggleOpen }) {
  return (
    <button
      type="button"
      className="wf-cu-row"
      data-testid="coming-up-row"
      aria-expanded={open}
      aria-controls={panelId}
      onClick={onToggleOpen}
    >
      <FamilyTile family={entry.family} type={entry.type} icon={entry.seasonIcon} />
      <span className="wf-cu-main" data-testid="coming-up-main">
        {watched && (
          <>
            <BookmarkMark className="wf-cu-watchmark" />
            <span className="sr-only">watching, </span>
          </>
        )}
        <span className="wf-cu-nm" data-testid="coming-up-title">{entry.title}</span>
        <RowTags entry={entry} />
      </span>
      <span className="sr-only">{', '}</span>
      <RowDate rail={entry.rail} />
      {entry.metric && (
        <>
          {' '}
          <span className="wf-cu-metric" data-testid="coming-up-metric">{entry.metric}</span>
        </>
      )}
      <Chevron open={open} className="wf-cu-chev" />
    </button>
  );
}

EntryRow.propTypes = {
  entry: PropTypes.shape({
    family: PropTypes.string,
    type: PropTypes.string,
    rail: PropTypes.object.isRequired,
    title: PropTypes.string.isRequired,
    metric: PropTypes.string,
    seasonIcon: PropTypes.string,
  }).isRequired,
  panelId: PropTypes.string.isRequired,
  open: PropTypes.bool.isRequired,
  watched: PropTypes.bool.isRequired,
  onToggleOpen: PropTypes.func,
};

/** The countdown and the one or two sentences of prose. */
function PanelLead({ rail, lead }) {
  return (
    <p className="wf-cu-lead">
      {rail.countdown && <span className="wf-cu-cd" data-testid="coming-up-countdown">{rail.countdown}</span>}
      {rail.countdown && lead ? ' ' : null}
      {lead && <span className="wf-cu-prose" data-testid="coming-up-prose">{lead}</span>}
    </p>
  );
}

PanelLead.propTypes = {
  rail: PropTypes.shape({ countdown: PropTypes.string }).isRequired,
  lead: PropTypes.string,
};

/**
 * The Lite locked row (coming-up-tide-light-locked-row-plan.md): where Pro's sunrise and sunset high-water rows sit.
 * Static: the sentence IS the worded upsell.
 */
function LockedRow() {
  return (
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
  );
}

/**
 * Every served fact in served order, one per line, each segment in its served tone. No labels and no separator
 * between facts (Fell F5h, D12: a list, not a dotted run); the tide delta leads where no sparkline draws.
 */
function FactsLine({ entry, delta }) {
  return (
    // Safari drops list semantics from a list styled `list-style: none`, so the role is stated on purpose.
    // eslint-disable-next-line jsx-a11y/no-redundant-roles
    <ul className="wf-cu-facts-line" role="list">
      {delta && (
        <li className="wf-cu-fact wf-cu-fact-delta" data-testid="coming-up-tide-delta">{delta}</li>
      )}
      {entry.facts.map((fact, i) => (
        // Index-keyed: the list is server-ordered and fixed per render, so position is the stable identity.
        <li key={`${entry.id}:fact:${i}`} className="wf-cu-fact" data-testid="coming-up-fact">
          {fact.segments.flatMap((segment, j) => [
            j > 0 ? ' ' : null,
            <span key={`${j}:${segment.text}`} data-tone={segment.tone}>{segment.text}</span>,
          ])}
        </li>
      ))}
    </ul>
  );
}

FactsLine.propTypes = {
  entry: PropTypes.shape({
    id: PropTypes.string.isRequired,
    facts: PropTypes.array.isRequired,
  }).isRequired,
  delta: PropTypes.string,
};

/**
 * The facts block: the line, the Lite locked row (gated on the wire flag alone, never on the client role, so a stale
 * session still draws the gap honestly) and the "How tide entries work" link on a tide run.
 */
function FactsBlock({ entry, delta, isTideRun }) {
  return (
    <div className="wf-cu-facts" data-testid="coming-up-facts">
      {sparklineDrawn(entry.tide) && <ComingUpTideSparkline tide={entry.tide} />}
      {(delta || entry.facts.length > 0) && <FactsLine entry={entry} delta={delta} />}
      {entry.lightRowsWithheld === true && <LockedRow />}
      {isTideRun && <GuideLink section="furtherAheadTides" label="How tide entries work" />}
    </div>
  );
}

FactsBlock.propTypes = {
  entry: PropTypes.shape({
    lightRowsWithheld: PropTypes.bool, tide: PropTypes.object, facts: PropTypes.array.isRequired,
  }).isRequired,
  delta: PropTypes.string,
  isTideRun: PropTypes.bool.isRequired,
};

/** The coincidence lines, one paragraph each. */
function CoincidenceBlock({ entry }) {
  return (
    <div className="wf-cu-coin" data-testid="coming-up-coincidence">
      {entry.coincidence.map((line, i) => {
        const coinIcon = almanacIconType(line);
        return (
          <p
            key={`${entry.id}:coin:${i}`}
            className="wf-cu-coin-line"
            data-family={line.family}
            data-testid="coming-up-coincidence-line"
          >
            <span className="wf-cu-coin-swatch" aria-hidden="true" />
            {coinIcon && (
              <span className="wf-cu-gi wf-cu-gi-sm" aria-hidden="true" data-testid="coming-up-coincidence-glyph">
                <TopicIcon type={coinIcon} className="wf-topic-ico-inline" />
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
  );
}

CoincidenceBlock.propTypes = {
  entry: PropTypes.shape({
    id: PropTypes.string.isRequired,
    coincidence: PropTypes.arrayOf(PropTypes.object).isRequired,
  }).isRequired,
};

/** The door beside the panel: the day chips, the withheld note, the quiet action button, a plain label or nothing. */
function EntryDoor({ entry, onGoToPlan, onShowOnMap }) {
  const kind = doorKind(entry);
  if (kind === 'none') return null;
  if (kind === 'chips') return <DayChips entry={entry} onShowOnMap={onShowOnMap} />;
  if (kind === 'withheld') {
    return (
      <span className="wf-cu-action wf-cu-action-withheld" data-testid="coming-up-action" data-withheld="true">
        {entry.actionNote}
      </span>
    );
  }
  if (kind === 'static') {
    // A season serves no action, so it has no door.
    if (!entry.action.label) return null;
    return <span className="wf-cu-action" data-testid="coming-up-action">{entry.action.label}</span>;
  }
  /** The one destination a single-action entry's quiet button can carry (dispatches on the served kind). */
  const handleAction = () => {
    const route = actionRoute(entry);
    if (route && route.to === 'plan') onGoToPlan(route.date);
    else if (route) onShowOnMap(route.handoff);
  };
  return (
    <button type="button" className="wf-cu-action" data-testid="coming-up-action" onClick={handleAction}>
      {entry.action.label}
    </button>
  );
}

EntryDoor.propTypes = {
  entry: PropTypes.shape({
    action: PropTypes.shape({ label: PropTypes.string.isRequired }).isRequired,
    actionNote: PropTypes.string,
  }).isRequired,
  onGoToPlan: PropTypes.func.isRequired,
  onShowOnMap: PropTypes.func.isRequired,
};

/** The opened panel, in order: lead, facts, coincidence lines, the threshold line, door, the outside line, Watch this date. */
export function EntryPanel({
  entry, lead, delta, isTideRun, onGoToPlan, onShowOnMap, outsideLine, watchedKeys, onWatchChange,
}) {
  return (
    <>
      <PanelLead rail={entry.rail} lead={lead} />

      {hasFactsBlock(delta, entry) && <FactsBlock entry={entry} delta={delta} isTideRun={isTideRun} />}

      {entry.coincidence && entry.coincidence.length > 0 && <CoincidenceBlock entry={entry} />}

      {entry.threshold && (
        <span className="wf-cu-threshold" data-testid="coming-up-threshold">{entry.threshold}</span>
      )}

      <EntryDoor entry={entry} onGoToPlan={onGoToPlan} onShowOnMap={onShowOnMap} />

      {outsideLine && (
        <p className="wf-cu-outside" data-testid="coming-up-outside-line">
          <span className="wf-cu-outside-dot" aria-hidden="true" />
          {outsideLine}
        </p>
      )}

      <WatchDateControl entry={entry} watchedKeys={watchedKeys} onWatchChange={onWatchChange} />
    </>
  );
}

EntryPanel.propTypes = {
  entry: PropTypes.shape({
    rail: PropTypes.object.isRequired,
    coincidence: PropTypes.arrayOf(PropTypes.object),
    threshold: PropTypes.string,
  }).isRequired,
  lead: PropTypes.string,
  delta: PropTypes.string,
  isTideRun: PropTypes.bool.isRequired,
  onGoToPlan: PropTypes.func.isRequired,
  onShowOnMap: PropTypes.func.isRequired,
  outsideLine: PropTypes.string,
  watchedKeys: PropTypes.arrayOf(PropTypes.string),
  onWatchChange: PropTypes.func,
};
