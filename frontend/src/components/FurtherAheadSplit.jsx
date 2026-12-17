import React from 'react';
import PropTypes from 'prop-types';
import ComingUpOutsideDoor from './subregions/ComingUpOutsideDoor.jsx';
import WindowComingUpWarning from './WindowComingUpWarning.jsx';
import FamilyTile from './shared/FamilyTile.jsx';
import BookmarkMark from './shared/BookmarkMark.jsx';
import { EntryPanel, RowDate, RowTags } from './WindowComingUpEntryParts.jsx';
import { entryContextOf } from './furtherAheadModel.js';
import {
  entryClassName, entryPanelId, isTideRunEntry, sparklineDrawn, tideDeltaText,
} from './windowComingUpEntryModel.js';

/** The id the desktop detail panel carries; the selected row's button controls it. */
export const DETAIL_PANEL_ID = 'further-ahead-detail';

/** The id of the detail panel's heading, which labels the region and takes focus from "Go to details". */
export const detailTitleId = (entry) => `${entryPanelId(entry.id)}-title`;

/**
 * The month bar (Fell F5h, D12): one real button per month that holds a row, "Dec 3" (month and row count), in a
 * labelled group. A tap scrolls to that month's rule; the current month carries {@code aria-current}. The count is part
 * of the visible text, and a screen-reader-only "dates" follows it, so the accessible name contains the visible text
 * (WCAG 2.5.3). It sticks under the section bar (phone, tablet and desktop alike; index.css).
 */
export function MonthBar({ chips, activeKey, onJump }) {
  if (chips.length === 0) return null;
  return (
    <div className="wf-cu-mbar-pin">
      <div className="wf-cu-mbar" role="group" aria-label="Jump to month" data-testid="coming-up-month-bar">
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            className="wf-cu-mchip"
            data-testid="coming-up-month-chip"
            data-month-key={chip.key}
            aria-current={chip.key === activeKey ? 'true' : undefined}
            onClick={() => onJump(chip.key)}
          >
            {chip.label}
            {' '}
            <span className="wf-cu-mchip-n">{chip.count}</span>
            {' '}
            <span className="sr-only">{chip.count === 1 ? 'date' : 'dates'}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

MonthBar.propTypes = {
  chips: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    count: PropTypes.number.isRequired,
  })).isRequired,
  activeKey: PropTypes.string,
  onJump: PropTypes.func.isRequired,
};

/**
 * "Go to details", after the selected desktop row only: a keyboard reader reaches the detail without tabbing the rest of
 * the list. Hidden until it takes focus; selecting a row itself moves no focus.
 */
function SkipToDetail({ entry }) {
  return (
    <button
      type="button"
      className="wf-cu-skip"
      data-testid="further-ahead-skip"
      aria-controls={DETAIL_PANEL_ID}
      onClick={() => document.getElementById(detailTitleId(entry))?.focus()}
    >
      {'Go to details '}
      <span className="sr-only">{`for ${entry.title}`}</span>
    </button>
  );
}

SkipToDetail.propTypes = { entry: PropTypes.shape({ id: PropTypes.string.isRequired, title: PropTypes.string }).isRequired };

/**
 * One desktop list row: family tile, title, date, figure, on one line. The whole line is a button that selects the row
 * (it opens nothing and moves no focus); the panel it shows is the detail on the right. A warning keeps its chip and
 * Met Office attribution drawn under the row (the licence), exactly as a closed phone row does.
 */
export function DeskRow({ entry, feed }) {
  const { watchedKeys, outsideLine, outsideDoor } = entryContextOf(entry, feed);
  const watched = watchedKeys.length > 0;
  const selected = feed.selectedId === entry.id;
  return (
    <div
      className={entryClassName(entry, watched)}
      role="listitem"
      data-testid="coming-up-entry"
      data-type={entry.type}
      data-family={entry.family}
      data-entry-id={entry.id}
      data-selected={selected ? 'true' : undefined}
      data-watched={watched ? 'true' : undefined}
    >
      <button
        type="button"
        className="wf-cu-drow"
        data-testid="coming-up-row"
        aria-current={selected ? 'true' : undefined}
        aria-controls={DETAIL_PANEL_ID}
        onClick={() => feed.select(entry.id)}
      >
        <FamilyTile family={entry.family} level={entry.warning?.level} />
        <span className="wf-cu-main" data-testid="coming-up-main">
          {watched && (
            <>
              <BookmarkMark className="wf-cu-watchmark" />
              <span className="sr-only">watching, </span>
            </>
          )}
          <span className="wf-cu-nm" data-testid="coming-up-title">{entry.title}</span>
          {entry.isNew && (
            <>
              {' '}
              <span className="wf-cu-new" data-testid="coming-up-new-flag">New</span>
            </>
          )}
          {entry.lightRowsWithheld === true && (
            <>
              {' '}
              <span className="wf-lens-pro" data-testid="coming-up-pro-mark">Pro</span>
            </>
          )}
        </span>
        <span className="sr-only">{', '}</span>
        <RowDate rail={entry.rail} />
        {entry.metric && (
          <>
            {' '}
            <span className="wf-cu-metric" data-testid="coming-up-metric">{entry.metric}</span>
          </>
        )}
      </button>
      {selected && <SkipToDetail entry={entry} />}
      {entry.warning && (
        <WindowComingUpWarning
          entry={entry}
          open={false}
          onGoToPlan={feed.onGoToPlan}
          locations={feed.locations}
          onShowWarningOnMap={feed.warningMapDoor}
          todayStr={feed.todayStr}
        />
      )}
      {outsideDoor && (
        <ComingUpOutsideDoor
          subject={outsideDoor.subject}
          count={outsideDoor.count}
          zeroPicks={outsideDoor.zeroPicks}
          note={outsideLine}
        />
      )}
    </div>
  );
}

DeskRow.propTypes = {
  entry: PropTypes.object.isRequired,
  feed: PropTypes.object.isRequired,
};

/**
 * The desktop detail panel: the selected entry in full. A region labelled by the entry's title (not a dialog), so
 * selecting a row changes what it holds and moves no focus. Holds what an opened phone row holds: the prose, facts,
 * coincidence lines, door and Watch this date.
 */
export function DetailPanel({ entry, feed }) {
  const titleId = detailTitleId(entry);
  const { watchedKeys, outsideLine } = entryContextOf(entry, feed);
  return (
    <section
      id={DETAIL_PANEL_ID}
      className="wf-cu-detail"
      aria-labelledby={titleId}
      data-testid="further-ahead-detail"
      data-family={entry.family}
      data-entry-id={entry.id}
    >
      <header className="wf-cu-dhead">
        <FamilyTile family={entry.family} level={entry.warning?.level} size="lg" />
        <div className="wf-cu-dhead-text">
          <h3 id={titleId} tabIndex={-1} className="wf-cu-dtitle" data-testid="further-ahead-detail-title">{entry.title}</h3>
          <p className="wf-cu-dsub"><RowDate rail={entry.rail} /></p>
          <RowTags entry={entry} />
        </div>
        {entry.metric && <span className="wf-cu-dmetric" data-testid="further-ahead-detail-metric">{entry.metric}</span>}
      </header>
      {entry.warning ? (
        <WindowComingUpWarning
          entry={entry}
          open
          panelId={`${entryPanelId(entry.id)}-detail`}
          onGoToPlan={feed.onGoToPlan}
          locations={feed.locations}
          onShowWarningOnMap={feed.warningMapDoor}
          todayStr={feed.todayStr}
        />
      ) : (
        <div className="wf-cu-panel" data-testid="coming-up-panel">
          <EntryPanel
            entry={entry}
            lead={entry.prose || entry.detail}
            delta={sparklineDrawn(entry.tide) ? null : tideDeltaText(entry.tide)}
            isTideRun={isTideRunEntry(entry)}
            onGoToPlan={feed.onGoToPlan}
            onShowOnMap={feed.onShowOnMap}
            outsideLine={outsideLine}
            watchedKeys={watchedKeys}
            // Pinned as the reader's own pick first: Watch this date can graduate the entry to a lane or move the
            // first-watched default, and the panel must stay on what the reader is looking at.
            onWatchChange={() => {
              feed.select(entry.id);
              feed.oweFocus({ watchedEntryId: entry.id });
            }}
          />
        </div>
      )}
    </section>
  );
}

DetailPanel.propTypes = {
  entry: PropTypes.object.isRequired,
  feed: PropTypes.object.isRequired,
};
