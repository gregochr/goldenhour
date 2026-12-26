import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addTravelDay } from '../api/travelDayApi.js';
import DataSplitLayout from './data/DataSplitLayout.jsx';
import TravelDaysListPane from './traveldays/TravelDaysListPane.jsx';
import TravelRangePanel from './traveldays/TravelRangePanel.jsx';
import TravelAddPanel from './traveldays/TravelAddPanel.jsx';
import useHashSelection from '../hooks/useHashSelection.js';
import useSettledPress from '../hooks/useSettledPress.js';
import usePanelEscape from '../hooks/usePanelEscape.js';
import useTravelWrites from '../hooks/useTravelWrites.js';
import useTravelRanges from '../hooks/useTravelRanges.js';
import useTravelReadBack from '../hooks/useTravelReadBack.js';
import useShownMonth from '../hooks/useShownMonth.js';
import useReturnToDay from '../hooks/useReturnToDay.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import TravelNotices from './traveldays/TravelNotices.jsx';
import {
  clearAddRefusals, dropRefusal, reportRefusal, setRemovalRefused, trackWrite, travelWrites,
} from '../utils/travelWrites.js';
import {
  draftSpan, isPastRange, monthOf, placeServerError, rangeText,
} from '../utils/travelDays.js';
import { noAnswer } from '../utils/noAnswer.js';
import { UNANSWERED_ADD } from '../utils/placeSentences.js';

/** The Manage tab key; the hash adds the open range's numeric id ({@code #manage/traveldays/12}). */
const TAB = 'traveldays';

/** Past starts collapsed; Upcoming open. */
const INITIAL_GROUPS = { upcoming: true, past: false };

/** One refusal, as the banner takes it. */
const notice = (key, about, message, onDismiss) => ({ key, about, message, onDismiss });

/** A refused add or save from an earlier form, or a range found gone; none while its range is still unnamed. */
function lateRefusal({
  kind, id, days, message, unanswered,
}, { ranges, loading, ownId }) {
  const drop = () => dropRefusal(kind, id, days);
  if (kind === 'gone') {
    const about = rangeText(days, new Date());
    return [notice(`gone-${id}`, about, `${about} has gone: it had already been removed.`, drop)];
  }
  // A removal with no answer: its own panel says it while the range is still listed.
  if (kind === 'remove') {
    if (id === ownId) return [];
    const about = rangeText(days, new Date());
    return [notice(`remove-${id}`, about, `${about}: ${message}`, drop)];
  }
  // With no answer it may have been made, so nothing says it was not.
  if (kind === 'add') {
    const about = rangeText(days, new Date());
    const said = unanswered ? `${about}: ${message}` : `${about} was not added: ${message}`;
    return [notice(`add-${days.startDate}-${days.endDate}`, about, said, drop)];
  }
  // A range that has left the list is named by the days sent; not while the list is loading, or it is named twice.
  const range = ranges.find((other) => other.id === id) ?? (loading ? null : days);
  if (!range) return [];
  const about = rangeText(range, new Date());
  const said = unanswered ? `Changes to ${about}: ${message}` : `Changes to ${about} were not saved: ${message}`;
  return [notice(`${kind}-${id}`, about, said, drop)];
}

/** Said once: a panel says its own refusal, and these are the rest. */
function refusalNotices({
  adding, selectedRange, addRefusal, dismissAddRefusal, ranges, failed, refusals, loading,
}) {
  const ownId = adding ? null : selectedRange?.id;
  return [
    ...(addRefusal && !adding ? [notice('bar-add', 'the new range', addRefusal, dismissAddRefusal)] : []),
    ...ranges.filter((range) => failed.includes(range.id) && range.id !== ownId).map((range) => {
      const about = rangeText(range, new Date());
      return notice(`remove-${range.id}`, about, `Failed to remove travel range: ${about}`,
        () => setRemovalRefused(range.id, false));
    }),
    ...refusals.flatMap((refusal) => lateRefusal(refusal, { ranges, loading, ownId })),
  ];
}

/**
 * Where the refusals go: the list, or, where the panel covers the list, above the panel ({@code abovePanel}, null
 * otherwise) together with the draft bar's ({@code barError}), which is behind the panel too.
 */
function placeNotices(notices, covered, barError) {
  if (!covered) return { inList: notices, abovePanel: null };
  return { inList: [], abovePanel: barError ? [barError, ...notices] : notices };
}

/** The draft bar's own refusal as a notice, for when the panel covers the bar; null when it has none. */
function barNotice(message, onDismiss) {
  return message ? notice('bar', 'the new range', message, onDismiss) : null;
}

/** The open panel as the layout takes it, with the refusals it covers above it; null when nothing is open. */
function panelSlot(panel, abovePanel) {
  if (panel == null) return null;
  return (
    <>
      {abovePanel ? <TravelNotices notices={abovePanel} className="px-[18px] pt-3 max-[639px]:px-4" /> : null}
      {panel}
    </>
  );
}

/** What the open panel is called (its accessible name, the phone's back label) and the key that switches it. */
function panelNaming(adding, selectedRange, editing) {
  let selectionKey = null;
  let panelLabel = 'Travel range';
  if (adding) {
    selectionKey = `add-${adding.key}`;
    panelLabel = 'Add travel days';
  } else if (selectedRange) {
    selectionKey = selectedRange.id;
    panelLabel = `${rangeText(selectedRange, new Date())} range`;
  }
  return {
    selectionKey,
    focusKey: `${selectionKey}-${editing ? 'edit' : 'view'}`,
    panelLabel,
    backLabel: editing ? rangeText(selectedRange, new Date()) : 'Travel days',
  };
}

/**
 * Operations → Travel days (runs-redesign-plan.md §5.6, R5; travel-days-calendar-plan.md): the ranges the overnight
 * batch skips, on the shared Data list-and-panel shell. The list pane carries the header, the month calendar and the
 * ranges (Upcoming open, Past collapsed); a row, or an away day on the calendar, opens that range's panel
 * ({@code #manage/traveldays/{id}}) for Edit and Remove; Add range opens the Add panel, and a drag across free days
 * on the calendar drafts a range (its bar adds it, or, with the Add panel open, the draft fills From and To).
 *
 * <p>This view owns the draft and the Add panel's fill, because a list row, the hash, a created range and the Add panel
 * all move them. The shown month is {@code useShownMonth}'s: any selection that does not come from a calendar cell
 * moves the calendar to the range's start month, and a cell press never does.
 *
 * <p>The list is the admin one with {@code includePast=true}, newest start first; the public endpoint the Plan, Map
 * and Ask read is untouched. Every clock read in this view is the real clock (R-D7): Operations does not follow
 * Rewind. A failed reload keeps the ranges already shown and says so in a banner.
 *
 * <p>An answer can arrive late. Once this view has gone it moves nothing (not the address either), and a refusal whose
 * form or draft bar is no longer showing goes to a banner (above the panel below the split width, where the panel
 * covers the list). A view opened while an earlier one's writes are out reads the list again as each answers, and
 * holds that write's control until it has. A removed range is not drawn again, whatever an older read says.
 *
 * <p>Every press that moves the panel or the address goes through {@code useSettledPress}, whole, so one made while a
 * closed dialog's history entry is still being taken off takes effect once it has been. The selects that follow an
 * answer yield to it.
 */
export default function TravelDaysView() {
  const { ranges, loading, loaded, error, load, loadWith } = useTravelRanges();
  const [adding, setAdding] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [groupOpen, setGroupOpen] = useState(INITIAL_GROUPS);
  const [draft, setDraft] = useState(null);
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftError, setDraftError] = useState('');
  // The draft the bar last posted: closing the Add panel does not throw it away. And its refusal, when the Add panel
  // had taken the bar's place.
  const [sentDraft, setSentDraft] = useState(null);
  const [addRefusal, setAddRefusal] = useState('');
  const { failed, refusals } = useTravelWrites();
  const split = useIsSplitLayout();
  const addCount = useRef(0);
  const panelRef = useRef(null);
  // Read inside async callbacks, so they see the panel as it is when a request returns, not as it was when it began.
  const savingRef = useRef(false);
  const draftPosting = useRef(false);
  const selectedIdRef = useRef(null);
  const editingRef = useRef(false);
  const addKeyRef = useRef(null);
  const draftRef = useRef(null);

  const { selectedId, select, clear } = useHashSelection(TAB);
  // Each press changes the view and the address together, so after a closing dialog both wait.
  const press = useSettledPress();

  const { isBehind, saveHeld, readSaved } = useTravelReadBack(load);
  const addHeld = isBehind('add', null);

  // Declared before the effect that keeps these refs, so StrictMode's extra clean-up is undone by the set-up after it.
  useEffect(() => () => {
    selectedIdRef.current = undefined;
    addKeyRef.current = undefined;
  }, []);

  // A draft never outlives the Add panel it was filling; the one the bar posted was never the panel's.
  const dropAddDraft = useCallback(() => {
    setDraft((current) => (current === sentDraft ? current : null));
  }, [sentDraft]);

  const selectedRange = useMemo(
    () => (selectedId == null ? null : ranges.find((range) => range.id === selectedId) ?? null),
    [ranges, selectedId],
  );

  // A hash naming no range (a pasted id that is gone) leaves the bare tab address, replacing the entry. Only once the
  // ranges have loaded: a failed first load says nothing about what exists.
  useEffect(() => {
    if (loaded && selectedId != null && selectedRange == null) clear({ replace: true });
  }, [loaded, selectedId, selectedRange, clear]);

  const { viewMonth, setViewMonth, setCellSelectId } = useShownMonth(selectedRange);

  // A different panel starts with no editor open (state adjusted while rendering, the pattern React documents).
  const [panelKey, setPanelKey] = useState(selectedId);
  if (panelKey !== selectedId) {
    setPanelKey(selectedId);
    setEditingId(null);
    // A range opened by Back, Forward or a pasted link takes the panel from an Add form that was open.
    if (selectedId != null) {
      setAdding(null);
      if (adding != null) dropAddDraft();
    }
  }

  const editing = selectedRange != null && editingId === selectedRange.id;
  const panelOpen = adding != null || selectedRange != null;

  const { focusRequest, setOriginIso } = useReturnToDay(panelOpen);

  useEffect(() => {
    selectedIdRef.current = selectedId;
    addKeyRef.current = adding?.key ?? null;
    editingRef.current = editing;
    draftRef.current = draft;
  }, [selectedId, adding, editing, draft]);

  // A save or remove in flight is never interrupted: Esc, the ×, the scrim and Back do nothing until it ends.
  const handleSavingChange = useCallback((saving) => { savingRef.current = saving; }, []);

  // Ignored while a save is out, both when pressed and when a waiting press comes to run.
  const closePanel = useCallback(() => {
    if (savingRef.current) return;
    press(() => {
      if (savingRef.current) return;
      if (addKeyRef.current != null) dropAddDraft();
      setAdding(null);
      setEditingId(null);
      clear();
    });
  }, [clear, dropAddDraft, press]);
  const cancelEdit = useCallback(() => {
    if (savingRef.current) return;
    press(() => {
      if (savingRef.current) return;
      setEditingId(null);
    });
  }, [press]);
  // Esc steps back from the editor first, then closes the panel.
  usePanelEscape({ active: panelOpen, panelRef, onEscape: editing ? cancelEdit : closePanel });

  const openRange = useCallback((range) => press(() => {
    setOriginIso(null);
    setCellSelectId(null);
    setViewMonth(monthOf(range.startDate));
    if (addKeyRef.current != null) dropAddDraft();
    setAdding(null);
    select(range.id);
  }), [select, dropAddDraft, setOriginIso, setCellSelectId, setViewMonth, press]);

  const openFromCell = useCallback((range, iso) => press(() => {
    setOriginIso(iso);
    if (range.id !== selectedId) setCellSelectId(range.id);
    // The Past group is collapsed by default: open it so the selected row is visible.
    if (isPastRange(range, new Date())) setGroupOpen((open) => ({ ...open, past: true }));
    if (addKeyRef.current != null) dropAddDraft();
    setAdding(null);
    select(range.id);
  }), [selectedId, select, dropAddDraft, setOriginIso, setCellSelectId, press]);

  // Header Add range. A draft made first seeds From and To (the reader dragged, then wanted a note), unless the bar's own
  // save is posting it. Read when the press runs, not when it was made: an answer or a drag may have come in the wait.
  const openAdd = useCallback(() => press(() => {
    addCount.current += 1;
    setAddRefusal('');
    clearAddRefusals();
    setEditingId(null);
    setOriginIso(null);
    if (selectedIdRef.current != null) clear();
    let from = '';
    let to = '';
    const drafted = draftRef.current;
    if (drafted && !draftPosting.current) {
      from = drafted.start;
      to = drafted.end ?? '';
      setDraft(null);
    }
    setAdding({
      from, to, key: addCount.current, fillSeq: 0, fillStart: '', fillEnd: '',
    });
  }), [clear, setOriginIso, press]);

  // The calendar's draft. A completed one fills the open Add panel (and leaves no bar); otherwise it is kept for the
  // bar. Ignored while the bar's save is posting, and a fill is not applied to an Add whose save is in flight.
  const handleDraftChange = useCallback((next) => {
    if (draftPosting.current) return;
    setDraftError('');
    setAddRefusal('');
    clearAddRefusals();
    const span = draftSpan(next);
    if (span?.end && adding != null) {
      if (savingRef.current) return;
      setDraft(null);
      setAdding((current) => (current == null ? current : {
        ...current, fillSeq: current.fillSeq + 1, fillStart: span.start, fillEnd: span.end,
      }));
      return;
    }
    setDraft(span);
  }, [adding]);

  // The reload comes first, so the panel never closes during the round trip. Then the Add gives way to the new range,
  // but only if that same Add is still the open panel: a reader who clicked elsewhere is not pulled away. The form closes
  // at once, waiting press or none, so it cannot send the same range twice; only opening the new range waits and yields.
  const handleCreated = useCallback(async (created, key) => {
    await loadWith(created);
    if (addKeyRef.current !== key) return;
    setAdding(null);
    // Removed while the list was being read: there is nothing left to open.
    if (travelWrites().removed.includes(created.id)) return;
    // Not the bar's post: it may still be out, and its refusal needs the bar and its dates.
    dropAddDraft();
    // An answer, not a press: it never takes away one that is waiting.
    press(() => {
      setCellSelectId(null);
      select(created.id);
    }, { yielding: true });
  }, [loadWith, select, dropAddDraft, setCellSelectId, press]);

  // The draft bar's Add range: posts the draft with no note. The draft is cleared only if it is still the one posted
  // (a newer drag survives), and the new range is opened only if the reader has not opened a panel or an editor meanwhile. A
  // refusal shows under the bar and keeps the draft.
  const addDraft = useCallback(async () => {
    if (draftPosting.current || addHeld || !draft?.end) return;
    const posted = draft;
    const selectionAtPress = selectedIdRef.current;
    draftPosting.current = true;
    setDraftSaving(true);
    setDraftError('');
    setAddRefusal('');
    setSentDraft(posted);
    try {
      const created = await trackWrite(
        'add', null, addTravelDay({ startDate: posted.start, endDate: posted.end, note: null }),
        { startDate: posted.start, endDate: posted.end },
      );
      setDraft((current) => (current && current.start === posted.start && current.end === posted.end ? null : current));
      await loadWith(created);
      if (travelWrites().removed.includes(created.id)) return;
      if (addKeyRef.current == null && selectedIdRef.current === selectionAtPress && !editingRef.current) {
        press(() => {
          setCellSelectId(null);
          select(created.id);
        }, { yielding: true });
      }
    } catch (err) {
      const lost = noAnswer(err);
      const message = lost ? UNANSWERED_ADD : placeServerError(err, 'Failed to add travel range').message;
      // It may have been made. A view that has gone is read back by the one that took its place.
      if (lost && addKeyRef.current !== undefined) void load();
      // With the Add panel open there is no bar to say it under.
      if (addKeyRef.current === undefined) {
        const days = { startDate: posted.start, endDate: posted.end };
        reportRefusal({
          kind: 'add', id: null, days, message, unanswered: lost,
        });
      } else if (addKeyRef.current === null) setDraftError(message);
      else setAddRefusal(message);
    } finally {
      draftPosting.current = false;
      setDraftSaving(false);
    }
  }, [draft, addHeld, load, loadWith, select, setCellSelectId, press]);

  // Only the removed range's own panel is closed: if the reader has since opened another, it stays.
  const handleRemoved = useCallback(async (removedId) => {
    if (selectedIdRef.current === removedId) clear({ replace: true });
    await load();
  }, [clear, load]);

  const toggleGroup = useCallback((id) => setGroupOpen((open) => ({ ...open, [id]: !open[id] })), []);

  let panel = null;
  if (adding) {
    panel = (
      <TravelAddPanel
        key={`add-${adding.key}`}
        initialFrom={adding.from}
        initialTo={adding.to}
        fillSeq={adding.fillSeq}
        fillStart={adding.fillStart}
        fillEnd={adding.fillEnd}
        held={addHeld}
        refusal={addRefusal}
        now={new Date()}
        onClose={closePanel}
        onCreated={(created) => handleCreated(created, adding.key)}
        onSavingChange={handleSavingChange}
        onUnanswered={load}
      />
    );
  } else if (selectedRange) {
    panel = (
      <TravelRangePanel
        key={selectedRange.id}
        range={selectedRange}
        now={new Date()}
        editing={editing}
        // A Remove pressed in the wait is out by the time this runs: no editor over it.
        onEditStart={() => press(() => { if (!savingRef.current) setEditingId(selectedRange.id); })}
        onEditCancel={cancelEdit}
        // Only the form that sent the save is closed: one opened since, on this range or another, may be being typed in.
        onSaved={(senderShown) => {
          if (senderShown) setEditingId(null);
          void readSaved(selectedRange.id);
        }}
        onRemoved={() => handleRemoved(selectedRange.id)}
        saveHeld={saveHeld(selectedRange.id)}
        removeHeld={isBehind('remove', selectedRange.id) && !failed.includes(selectedRange.id)}
        onClose={closePanel}
        onSavingChange={handleSavingChange}
        onUnanswered={() => void readSaved(selectedRange.id)}
      />
    );
  }

  const notices = refusalNotices({
    adding, selectedRange, addRefusal, dismissAddRefusal: () => setAddRefusal(''), ranges, failed, refusals, loading,
  });
  // The bar, and what it says, are behind the panel below the split width.
  const covered = panel != null && !split;
  const bar = barNotice(adding ? '' : draftError, () => setDraftError(''));
  const { inList, abovePanel } = placeNotices(notices, covered, bar);

  const { selectionKey, focusKey, panelLabel, backLabel } = panelNaming(adding, selectedRange, editing);

  return (
    <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="travel-days-view">
      <DataSplitLayout
        list={(
          <TravelDaysListPane
            ranges={ranges}
            loading={loading}
            error={error}
            notices={inList}
            now={new Date()}
            selectedId={selectedRange?.id ?? null}
            groupOpen={groupOpen}
            onToggleGroup={toggleGroup}
            onSelect={openRange}
            onAdd={openAdd}
            calendar={{
              viewMonth,
              onViewMonthChange: setViewMonth,
              draft,
              onDraftChange: handleDraftChange,
              addOpen: adding != null,
              onSelectRange: openFromCell,
              onAddDraft: addDraft,
              draftSaving,
              addHeld,
              draftError,
              focusRequest,
            }}
          />
        )}
        panel={panelSlot(panel, abovePanel)}
        onClose={closePanel}
        panelLabel={panelLabel}
        backLabel={backLabel}
        onBack={editing ? cancelEdit : closePanel}
        panelRef={panelRef}
        selectionKey={selectionKey}
        focusKey={focusKey}
        rowTestIdPrefix="travel-days"
        testId="travel-split"
      />
    </div>
  );
}
