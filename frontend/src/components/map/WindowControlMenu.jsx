import PropTypes from 'prop-types';
import { verdictScopeSpoken } from '../../utils/reachLens.js';
import GuideLink from '../guide/GuideLink.jsx';
import ProUpsellDoor, { AURORA_UPSELL_BODY, AURORA_UPSELL_HEADING } from '../shared/ProUpsell.jsx';
import { WindowRow } from './WindowControlParts.jsx';
import { topicSlotCount } from './windowControlModel.js';
import { dayHeadingClass, dayHeadingName } from './windowControlModel.js';
import DayName from '../shared/DayName.jsx';
import { dayName } from '../../utils/dayNames.js';
import {
  EarlierHeadPropTypes, ScopeNotePropTypes, EarlierDaysPropTypes, LaterDaysPropTypes, MoreRowPropTypes,
  AuroraDoorFooterPropTypes, WindowMenuPropTypes
} from './windowControlPropTypes.js';

/**
 * The EARLIER group's header and Load row (outcome-rating-plan.md §2 #2, O3b), above the
 * windows they precede. ⚠️ Outside the listbox because the Load row
 * chooses no window, and `role="listbox"` admits only options. It is the first row under
 * the header, so the listbox starts right after it and the menu still reads, and scrolls,
 * as one list: header, Load row, past days, future days.
 */
export function EarlierHead({
  showEarlier, noStoredLine, failedLine, loadable, loading, olderDayLabel, onLoadOlder,
}) {
  return (
    <>
      {showEarlier && (
        <div data-testid="wf-win-earlier" className="wf-win-earlier">
          Earlier
          <span className="wf-win-earlier-hint">rate how it went</span>
        </div>
      )}
      {noStoredLine && (
        <div data-testid="wf-win-none" className="wf-win-none">{noStoredLine}</div>
      )}
      {failedLine && (
        <div data-testid="wf-win-failed-row" className="wf-win-none">{failedLine}</div>
      )}
      {showEarlier && loadable && (
        <button
          type="button"
          data-testid="wf-win-load"
          className="wf-win-row wf-win-load"
          disabled={loading}
          onClick={onLoadOlder}
        >
          {/* The kind-chip slot, `.wf-win-load-chip` (the prototype's `.wk.lo`). The glyph is
              decoration; the row's accessible name is its text, which already says what it fetches. */}
          <span className="wf-hc-sun wf-win-load-chip" aria-hidden="true">&#8593;</span>
          <span className="wf-win-row-main">
            <b className="wf-win-load-title">{`Load ${olderDayLabel}`}</b>
            {/* Defensive, like the pill's separators: the column is flex, so a browser spaces
                the two lines itself; jsdom reads them as inline and glued the name otherwise. */}
            {' '}
            <span className="wf-win-load-sub">
              {`or press ‹ past the oldest window · fetches ${olderDayLabel}`}
            </span>
          </span>
        </button>
      )}
    </>
  );
}

EarlierHead.propTypes = EarlierHeadPropTypes;

/** The scope note over the listbox. */
function ScopeNote({ listScope, listScopeText }) {
  return (
    // Every verdict word below is for the active drive tier (reach-scoped-card-plan R3, D6). Printed short,
    // spoken long; outside the listbox, which admits only options.
    <div id="wf-win-scope-note" className="wf-win-scope-note" data-testid="wf-win-scope-note">
      <span aria-hidden="true">{`Verdicts ${listScopeText}`}</span>
      <span className="sr-only">{`Verdicts ${verdictScopeSpoken(listScope)}`}</span>
    </div>
  );
}

ScopeNote.propTypes = ScopeNotePropTypes;

/**
 * The EARLIER group's days: a sub-header per past day, then its rows (sunrise first).
 * ⚠️ Keys carry the set — a date can be in both (see `earlierGroups`).
 */
function EarlierDays({ earlierGroups, rowProps, ratedCounts }) {
  return earlierGroups.map((group) => (
    <div key={`earlier:${group.date}`}>
      <div data-testid="wf-win-sub" className="wf-win-sub">
        <DayName name={dayName(group.date, rowProps.todayStr)} />
      </div>
      {group.rows.map((row) => (
        <WindowRow
          key={row.id}
          row={row}
          active={row.id === rowProps.activeId}
          onSelect={() => rowProps.selectRow(row)}
          ratedCount={ratedCounts?.get(row.id) ?? null}
          shaped={rowProps.shaped}
          verdict={rowProps.verdicts?.get(row.id) ?? null}
          auroraAlertNight={rowProps.auroraAlertNight}
          auroraAlertLevel={rowProps.auroraAlertLevel}
        />
      ))}
    </div>
  ));
}

EarlierDays.propTypes = EarlierDaysPropTypes;

/** The future days: a heading per day, then its rows. */
function LaterDays({ earlierGroups, laterGroups, rowProps }) {
  return laterGroups.map((group, index) => (
    <div key={`day:${group.date}`}>
      <div
        data-testid="wf-win-day"
        // The first future day under an EARLIER group wears the rule the group's own
        // `:first-child` would otherwise take off it.
        className={dayHeadingClass(index, earlierGroups.length)}
      >
        <DayName name={dayHeadingName(group, rowProps.todayStr)} />
      </div>
      {group.rows.map((row) => (
        <WindowRow
          key={row.id}
          row={row}
          active={row.id === rowProps.activeId}
          onSelect={() => rowProps.selectRow(row)}
          shaped={rowProps.shaped}
          verdict={rowProps.verdicts?.get(row.id) ?? null}
          auroraAlertNight={rowProps.auroraAlertNight}
          auroraAlertLevel={rowProps.auroraAlertLevel}
        />
      ))}
    </div>
  ));
}

LaterDays.propTypes = LaterDaysPropTypes;

/**
 * The drilldown's entry (map-landing-plan.md §3 L5) — below the windows, because it is
 * about the one already chosen rather than a way to choose another. `RegionsJump`'s reset
 * row is the same idiom at the other end of its list.
 *
 * <p>⚠️ Outside the listbox for the same reason as the Load row: it selects no window.
 */
function MoreRow({ onOpenWindowPanel, setOpen, pillRef }) {
  return (
    <button
      type="button"
      data-testid="wf-win-more"
      className="wf-win-row wf-win-landing wf-win-more"
      // The app's own convention for a control that opens a dialog — eight siblings in
      // `components/map/` carry it, including both panels this row leads to. It was the one
      // route into the drilldown without it (review, #792).
      aria-haspopup="dialog"
      onClick={() => {
        setOpen(false);
        onOpenWindowPanel();
        // ⚠️ **Not optional.** This button unmounts itself, so without this focus falls to
        // `<body>` —
        // and `MapView`'s Escape handler is a React `onKeyDown` on the map pane's root,
        // which a press on `<body>` never reaches. The panel would then be un-closable by
        // keyboard on the ONLY route that opens it (plan §3 L5 step 5 asks for Escape by
        // name). Focus returns to the pill, which is inside the pane and still on screen.
        pillRef.current?.focus();
      }}
    >
      <span className="wf-win-landing-txt">
        <span aria-hidden="true">&#9636;{' '}</span>
        This window, region by region
      </span>
    </button>
  );
}

MoreRow.propTypes = MoreRowPropTypes;

/**
 * The Lite aurora door (docs/engineering/aurora-pro-door-plan.md §2.2): a footer AFTER the listbox and
 * the drilldown row, never inside the listbox (its children must be options), and not an
 * event: it is no row, so no stepper, count or selection ever reaches it.
 */
function AuroraDoorFooter({ auroraDoor, pillRef }) {
  return (
    <div data-testid="wf-win-aurora-door" className="wf-win-aurora-door">
      <ProUpsellDoor
        label={auroraDoor.label}
        heading={AURORA_UPSELL_HEADING}
        body={AURORA_UPSELL_BODY}
        testIdPrefix="wf-aurora-upsell"
        className="wf-pro-upsell-door--inline"
        unmountFocusRef={pillRef}
        guide={{ section: 'auroraMap' }}
      />
    </div>
  );
}

AuroraDoorFooter.propTypes = AuroraDoorFooterPropTypes;

/** The scrolling body, or (on a phone, which keeps its one scroll box) no wrapper at all. */
function Body({ split, children }) {
  return split ? <div data-testid="wf-win-menu-body" className="wf-win-menu-body">{children}</div> : children;
}

Body.propTypes = { split: PropTypes.bool.isRequired, children: PropTypes.node.isRequired };

/**
 * The open dropdown, a head over a body. The HEAD is the pull-down block (the window's light and "Tide this window"):
 * it never scrolls, so it is in view whichever window is active. The BODY (`.wf-win-menu-body`, the one scroll box)
 * holds the EARLIER header and Load row, the scope note, the LISTBOX, the drilldown row, the Lite aurora door and the
 * guide link; `useMenuScroll` scrolls it to the active row. The DOM order is the reading order: pull-down, earlier head,
 * scope note, listbox, drilldown row, door, guide.
 *
 * <p>⚠️ **Where the frame leaves too little room for the head and about three rows** the outer box takes the scroll and
 * the body does not (`data-fit="short"`, `menuFitMode`), so the two never scroll at once. The outer box keeps the id,
 * test-id, class and the `max-height` `useFitToFrame` gives it. On a phone (`split` false) none of this applies: the
 * dropdown is the one scroll box it always was, with no head, body or fit.
 */
export default function WindowMenu({
  menuRef, split = true, pulldown = null, head, list, rowProps, rowFocus, ratedCounts, onOpenWindowPanel, auroraDoor, setOpen, pillRef,
}) {
  const { earlierGroups, laterGroups, listScope, listScopeText } = list;
  return (
    <div
      ref={menuRef}
      id="wf-win-menu"
      data-testid="wf-win-menu"
      className={split ? 'wf-win-menu wf-win-menu-split' : 'wf-win-menu'}
    >
      {/* The pull-down block (Fell F5e): the window's light and "Tide this window". Like the EARLIER head below it sits
          OUTSIDE the listbox, which admits only options; it is no part of the choice of a window. It is the menu's
          non-scrolling head. */}
      {pulldown && (split ? <div data-testid="wf-win-menu-head" className="wf-win-menu-head">{pulldown}</div> : pulldown)}
      <Body split={split}>
        <EarlierHead {...head} />
        {/* ⚠️ The LISTBOX is this inner element, not the popup box above it. `role="listbox"`
            admits only `option` (and `group`) children, and the EARLIER header, the Load row and the
            drilldown row are none of them — they choose no window, so leaving them inside left
            children a listbox-navigating screen reader could not reach by the roles the container
            promises. The popup box keeps the
            test-id and the class; the id moved here WITH the role, so the pill's `aria-controls`
            still names the listbox itself rather than a generic wrapper.

            ⚠️ **This does NOT make the listbox fully conforming, and an earlier revision of this
            comment implied it did.** The day-group wrappers below are `div`s with no role, each
            holding a text-bearing `.wf-win-day` heading — also neither `option` nor `group`. That
            is pre-existing, and it is left alone rather than quietly rolled into an unrelated
            commit; but it is the same class of problem, and this note must not be read as saying
            it was handled. */}
        {listScopeText && <ScopeNote listScope={listScope} listScopeText={listScopeText} />}
        <div
          role="listbox"
          id="wf-win-listbox"
          data-testid="wf-win-listbox"
          aria-label="Choose an event"
          data-topic-slots={topicSlotCount([...earlierGroups, ...laterGroups])}
          aria-describedby={listScopeText ? 'wf-win-scope-note' : undefined}
          onFocus={rowFocus.onFocus}
          onBlur={rowFocus.onBlur}
          onPointerDown={rowFocus.onPointerDown}
        >
          <EarlierDays earlierGroups={earlierGroups} rowProps={rowProps} ratedCounts={ratedCounts} />
          <LaterDays earlierGroups={earlierGroups} laterGroups={laterGroups} rowProps={rowProps} />
        </div>
        {onOpenWindowPanel && (
          <MoreRow onOpenWindowPanel={onOpenWindowPanel} setOpen={setOpen} pillRef={pillRef} />
        )}
        {auroraDoor && <AuroraDoorFooter auroraDoor={auroraDoor} pillRef={pillRef} />}
        <div data-testid="wf-win-guide" className="wf-win-guide">
          <GuideLink section="mapWindow" label="How the window control works" />
        </div>
      </Body>
    </div>
  );
}

WindowMenu.propTypes = WindowMenuPropTypes;
