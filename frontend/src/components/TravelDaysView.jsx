import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addTravelDay, fetchTravelDays } from '../api/travelDayApi.js';
import DataSplitLayout from './data/DataSplitLayout.jsx';
import TravelDaysListPane from './traveldays/TravelDaysListPane.jsx';
import TravelRangePanel from './traveldays/TravelRangePanel.jsx';
import TravelAddPanel from './traveldays/TravelAddPanel.jsx';
import useHashSelection from '../hooks/useHashSelection.js';
import usePanelEscape from '../hooks/usePanelEscape.js';
import useTravelWrites from '../hooks/useTravelWrites.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import TravelNotices from './traveldays/TravelNotices.jsx';
import {
  clearAddRefusals, reportRefusal, trackWrite, travelWrites,
} from '../utils/travelWrites.js';
import { ukDateStr } from '../utils/mapDates.js';
import {
  draftSpan, isPastRange, monthOf, placeServerError, rangeText,
} from '../utils/travelDays.js';

/** The Manage tab key; the hash adds the open range's numeric id ({@code #manage/traveldays/12}). */
const TAB = 'traveldays';

/** Past starts collapsed; Upcoming open. */
const INITIAL_GROUPS = { upcoming: true, past: false };

/**
 * Operations → Travel days (runs-redesign-plan.md §5.6, R5; travel-days-calendar-plan.md): the ranges the overnight
 * batch skips, on the shared Data list-and-panel shell. The list pane carries the header, the month calendar and the
 * ranges (Upcoming open, Past collapsed); a row, or an away day on the calendar, opens that range's panel
 * ({@code #manage/traveldays/{id}}) for Edit and Remove; Add range opens the Add panel, and a drag across free days
 * on the calendar drafts a range (its bar adds it, or, with the Add panel open, the draft fills From and To).
 *
 * <p>This view owns the shown month, the draft and the Add panel's fill, because a list row, the hash, a created range
 * and the Add panel all move them. Any selection that does not come from a calendar cell moves the calendar to the
 * range's start month; a cell press never does.
 *
 * <p>The list is the admin one with {@code includePast=true}, newest start first; the public endpoint the Plan, Map
 * and Ask read is untouched. Every clock read in this view is the real clock (R-D7): Operations does not follow
 * Rewind. A failed reload keeps the ranges already shown and says so in a banner.
 *
 * <p>An answer can arrive late. Once this view has gone it moves nothing (not the address either), and a refusal whose
 * form or draft bar is no longer showing goes to a banner (above the panel below the split width, where the panel
 * covers the list). A view opened while an earlier one's writes are out reads the list again as each answers, and
 * holds that write's control until it has. A removed range is not drawn again, whatever an older read says.
 */
export default function TravelDaysView() {
  const [readRanges, setRanges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [groupOpen, setGroupOpen] = useState(INITIAL_GROUPS);
  const [viewMonth, setViewMonth] = useState(() => monthOf(ukDateStr(new Date())));
  const [draft, setDraft] = useState(null);
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftError, setDraftError] = useState('');
  // The draft the bar last posted: closing the Add panel does not throw it away. And its refusal, when the Add panel
  // had taken the bar's place.
  const [sentDraft, setSentDraft] = useState(null);
  const [addRefusal, setAddRefusal] = useState('');
  const { failed, removed, refusals } = useTravelWrites();
  const ranges = useMemo(() => readRanges.filter((range) => !removed.includes(range.id)), [readRanges, removed]);
  const split = useIsSplitLayout();
  // The writes already out when this view opened, each until the list has been read again after it.
  const [atOpen] = useState(() => travelWrites().out);
  const [behind, setBehind] = useState(atOpen);
  // The range a calendar cell last opened (consumed once, so Back to it later still moves the month), the day that
  // opened the open panel, and the request that puts focus back on it.
  const [cellSelectId, setCellSelectId] = useState(null);
  const [originIso, setOriginIso] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const addCount = useRef(0);
  const panelRef = useRef(null);
  // Read inside async callbacks, so they see the panel as it is when a request returns, not as it was when it began.
  const savingRef = useRef(false);
  const draftPosting = useRef(false);
  const selectedIdRef = useRef(null);
  const addKeyRef = useRef(null);
  // A read is dropped only for a newer one that succeeded: an older answer after that would undo what it showed.
  const loadCount = useRef(0);
  const appliedRead = useRef(0);
  const failedRead = useRef(0);

  const { selectedId, select, clear } = useHashSelection(TAB);

  const load = useCallback(async () => {
    loadCount.current += 1;
    const mine = loadCount.current;
    try {
      const next = await fetchTravelDays({ includePast: true });
      if (mine < appliedRead.current) return false;
      appliedRead.current = mine;
      setRanges(next);
      if (mine > failedRead.current) setError(null);
      setLoaded(true);
      setLoading(false);
      // False with a newer read still out: that one may yet fail, or not be here for a while.
      return mine === loadCount.current;
    } catch {
      if (mine !== loadCount.current) return false;
      failedRead.current = mine;
      setError('Failed to load travel days');
      setLoading(false);
      return false;
    }
  }, []);

  // A range just made is merged in when the read for it failed or was overtaken. A removed one stays undrawn.
  const loadWith = useCallback(async (created) => {
    if (await load()) return;
    setRanges((current) => (current.some((r) => r.id === created.id) ? current : [created, ...current]));
  }, [load]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  // The list above is read at once, so a write that never answers holds up nothing but its own control.
  useEffect(() => {
    let live = true;
    atOpen.forEach((write) => {
      void write.settled.then(async () => {
        if (!live) return;
        await load();
        if (live) setBehind((current) => current.filter((other) => other !== write));
      });
    });
    return () => { live = false; };
  }, [atOpen, load]);
  const isBehind = (kind, id) => behind.some((write) => write.kind === kind && write.id === id);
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

  // A range that did not come from a calendar cell (a row, Back, Forward, a pasted link once the ranges have loaded)
  // takes the calendar to its start month. Seeded null, so a deep link on first load counts.
  const [shownRangeId, setShownRangeId] = useState(null);
  const resolvedId = selectedRange?.id ?? null;
  if (shownRangeId !== resolvedId) {
    setShownRangeId(resolvedId);
    if (resolvedId != null) {
      if (cellSelectId === resolvedId) setCellSelectId(null);
      else setViewMonth(monthOf(selectedRange.startDate));
    }
  }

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

  // Closing a panel that a calendar day opened puts focus back on that day (the grid, with its cursor there).
  const [wasPanelOpen, setWasPanelOpen] = useState(false);
  if (wasPanelOpen !== panelOpen) {
    setWasPanelOpen(panelOpen);
    if (wasPanelOpen && !panelOpen && originIso != null) {
      setFocusRequest((current) => ({ iso: originIso, seq: (current?.seq ?? 0) + 1 }));
      setOriginIso(null);
    }
  }

  useEffect(() => {
    selectedIdRef.current = selectedId;
    addKeyRef.current = adding?.key ?? null;
  }, [selectedId, adding]);

  // A save or remove in flight is never interrupted: Esc, the ×, the scrim and Back do nothing until it ends.
  const handleSavingChange = useCallback((saving) => { savingRef.current = saving; }, []);

  const closePanel = useCallback(() => {
    if (savingRef.current) return;
    if (adding != null) dropAddDraft();
    setAdding(null);
    setEditingId(null);
    clear();
  }, [adding, clear, dropAddDraft]);
  const cancelEdit = useCallback(() => {
    if (savingRef.current) return;
    setEditingId(null);
  }, []);
  // Esc steps back from the editor first, then closes the panel.
  usePanelEscape({ active: panelOpen, panelRef, onEscape: editing ? cancelEdit : closePanel });

  const openRange = useCallback((range) => {
    setOriginIso(null);
    setCellSelectId(null);
    setViewMonth(monthOf(range.startDate));
    if (adding != null) dropAddDraft();
    setAdding(null);
    select(range.id);
  }, [adding, select, dropAddDraft]);

  const openFromCell = useCallback((range, iso) => {
    setOriginIso(iso);
    if (range.id !== selectedId) setCellSelectId(range.id);
    // The Past group is collapsed by default: open it so the selected row is visible.
    if (isPastRange(range, new Date())) setGroupOpen((open) => ({ ...open, past: true }));
    if (adding != null) dropAddDraft();
    setAdding(null);
    select(range.id);
  }, [adding, selectedId, select, dropAddDraft]);

  // Header Add range. A draft made first seeds From and To (the reader dragged, then wanted a note), unless the bar's own
  // save is posting it.
  const openAdd = useCallback(() => {
    addCount.current += 1;
    setAddRefusal('');
    clearAddRefusals();
    setEditingId(null);
    setOriginIso(null);
    if (selectedId != null) clear();
    let from = '';
    let to = '';
    if (draft && !draftPosting.current) {
      from = draft.start;
      to = draft.end ?? '';
      setDraft(null);
    }
    setAdding({
      from, to, key: addCount.current, fillSeq: 0, fillStart: '', fillEnd: '',
    });
  }, [selectedId, clear, draft]);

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
  // but only if that same Add is still the open panel: a reader who clicked elsewhere is not pulled away.
  const handleCreated = useCallback(async (created, key) => {
    await loadWith(created);
    if (addKeyRef.current !== key) return;
    setAdding(null);
    // Removed while the list was being read: there is nothing left to open.
    if (travelWrites().removed.includes(created.id)) return;
    // Not the bar's post: it may still be out, and its refusal needs the bar and its dates.
    dropAddDraft();
    setCellSelectId(null);
    select(created.id);
  }, [loadWith, select, dropAddDraft]);

  // The draft bar's Add range: posts the draft with no note. The draft is cleared only if it is still the one posted
  // (a newer drag survives), and the new range is opened only if the reader has not opened a panel meanwhile. A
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
      );
      setDraft((current) => (current && current.start === posted.start && current.end === posted.end ? null : current));
      await loadWith(created);
      if (travelWrites().removed.includes(created.id)) return;
      if (addKeyRef.current == null && selectedIdRef.current === selectionAtPress) {
        setCellSelectId(null);
        setViewMonth(monthOf(created.startDate ?? posted.start));
        select(created.id);
      }
    } catch (err) {
      const { message } = placeServerError(err, 'Failed to add travel range');
      // With the Add panel open there is no bar to say it under.
      if (addKeyRef.current === undefined) {
        const days = { startDate: posted.start, endDate: posted.end };
        reportRefusal({
          kind: 'add', id: null, days, message,
        });
      } else if (addKeyRef.current === null) setDraftError(message);
      else setAddRefusal(message);
    } finally {
      draftPosting.current = false;
      setDraftSaving(false);
    }
  }, [draft, addHeld, loadWith, select]);

  // Only the saved range's own editor closes: the reader may be typing in another's by now.
  const handleSaved = useCallback(async (savedId) => {
    setEditingId((current) => (current === savedId ? null : current));
    await load();
  }, [load]);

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
      />
    );
  } else if (selectedRange) {
    panel = (
      <TravelRangePanel
        key={selectedRange.id}
        range={selectedRange}
        now={new Date()}
        editing={editing}
        onEditStart={() => setEditingId(selectedRange.id)}
        onEditCancel={cancelEdit}
        onSaved={() => handleSaved(selectedRange.id)}
        onRemoved={() => handleRemoved(selectedRange.id)}
        saveHeld={isBehind('save', selectedRange.id)}
        removeHeld={isBehind('remove', selectedRange.id) && !failed.includes(selectedRange.id)}
        onClose={closePanel}
        onSavingChange={handleSavingChange}
      />
    );
  }

  // Said once: a panel says its own refusal, and the rest go to the list, or over the panel where it covers the list.
  const ownId = adding ? null : selectedRange?.id;
  const notices = [
    ...(addRefusal && !adding ? [addRefusal] : []),
    ...ranges.filter((range) => failed.includes(range.id) && range.id !== ownId)
      .map((range) => `Failed to remove travel range: ${rangeText(range, new Date())}`),
    ...refusals.flatMap(({
      kind, id, days, message,
    }) => {
      if (kind === 'add') return [`${rangeText(days, new Date())} was not added: ${message}`];
      const range = ranges.find((other) => other.id === id);
      return range ? [`Changes to ${rangeText(range, new Date())} were not saved: ${message}`] : [];
    }),
  ];
  const overPanel = panel != null && !split;
  // The bar, and what it says, are behind the panel there.
  const overPanelNotices = draftError && !adding ? [draftError, ...notices] : notices;
  if (panel != null) {
    panel = (
      <>
        {overPanel ? <TravelNotices notices={overPanelNotices} className="px-[18px] pt-3 max-[639px]:px-4" /> : null}
        {panel}
      </>
    );
  }

  let selectionKey = null;
  if (adding) selectionKey = `add-${adding.key}`;
  else if (selectedRange) selectionKey = selectedRange.id;

  return (
    <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="travel-days-view">
      <DataSplitLayout
        list={(
          <TravelDaysListPane
            ranges={ranges}
            loading={loading}
            error={error}
            notices={overPanel ? [] : notices}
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
        panel={panel}
        onClose={closePanel}
        panelLabel={adding ? 'Add travel days' : `${selectedRange ? rangeText(selectedRange, new Date()) : 'Travel'} range`}
        backLabel={editing ? rangeText(selectedRange, new Date()) : 'Travel days'}
        onBack={editing ? cancelEdit : closePanel}
        panelRef={panelRef}
        selectionKey={selectionKey}
        focusKey={`${selectionKey}-${editing ? 'edit' : 'view'}`}
        rowTestIdPrefix="travel-days"
        testId="travel-split"
      />
    </div>
  );
}
