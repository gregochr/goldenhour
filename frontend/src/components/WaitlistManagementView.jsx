import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { getWaitlist, inviteWaitlistEntry, removeWaitlistEntry } from '../api/waitlistApi.js';
import DataGrid from './data/DataGrid.jsx';
import DataSplitLayout from './data/DataSplitLayout.jsx';
import { DataSearch, DataTools } from './data/DataTools.jsx';
import KvList from './data/KvList.jsx';
import PanelSection from './data/PanelSection.jsx';
import PanelShell from './data/PanelShell.jsx';
import SubRegionToast from './subregions/SubRegionToast.jsx';
import useHashSelection from '../hooks/useHashSelection.js';
import usePanelEscape from '../hooks/usePanelEscape.js';
import useWaitlistPending, { trackWaitlistRequest, waitlistRequestsSettled } from '../hooks/useWaitlistPending.js';
import { formatDataDateTime, formatPlainDate, formatWaiting } from '../utils/dataDates.js';
import { downloadTextFile, waitlistCsv, waitlistEmailLines } from '../utils/waitlistExport.js';
import { textButtonClass } from './users/userFormClasses.js';

/** The Manage tab key; the hash is {@code #manage/waitlist/{id}}. */
const TAB = 'waitlist';

/** How long a re-read may take before its row is given back. The invitation and the removal are never timed out. */
const REREAD_TIMEOUT_MS = 10000;

/** What the screen says when the list could not be read again. */
const NOT_REFRESHED = "Couldn't refresh the list.";

/** The invitation status line: "Invited 9 Apr 2026 · expires 16 Apr 2026", or "Not invited". */
function invitationText(entry) {
  if (!entry.invitedAt) return 'Not invited';
  return `Invited ${formatPlainDate(entry.invitedAt)} · expires ${formatPlainDate(entry.inviteExpiresAt)}`;
}

/** The server's own sentence from a failed request, else the fallback. */
function errorSentence(err, fallback) {
  return err?.response?.data?.error ?? fallback;
}

/**
 * The panel's two requests and what they leave behind: busy while one is out, then a notice or the server's sentence.
 * A removal that succeeds leaves busy on, because the panel is about to close. A refusal that lands after the panel has
 * gone is handed to {@code onLateError} with the address, or it would be reported nowhere.
 */
function useWaitlistActions(entry, onInvite, onRemove, onLateError) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function refused(err, fallback) {
    const sentence = errorSentence(err, fallback);
    if (mounted.current) setError(sentence);
    else onLateError(`${entry.email}: ${sentence}`);
  }

  async function invite() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const refreshed = await onInvite(entry);
      setNotice(refreshed ? 'Invitation sent.' : `Invitation sent. ${NOT_REFRESHED}`);
    } catch (err) {
      refused(err, "Couldn't send the invitation. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await onRemove(entry);
    } catch (err) {
      refused(err, "Couldn't remove the entry. Please try again.");
      setBusy(false);
    }
  }

  return { busy, notice, error, invite, remove };
}

/**
 * The second step of Remove: keep the entry, or remove it. Keep comes first, where Remove was, and takes focus; "Remove
 * for good" sits clear of that spot. So a double click or a held Enter on Remove lands on Keep, never on the deletion.
 */
function RemoveConfirm({ busy, keepButtonRef, onRemove, onKeep }) {
  return (
    <>
      <button
        type="button"
        className={`${textButtonClass} text-xs max-[639px]:min-h-11`}
        ref={keepButtonRef}
        disabled={busy}
        onClick={onKeep}
        data-testid="waitlist-remove-cancel"
      >
        Keep
      </button>
      <button
        type="button"
        className="ml-4 min-h-9 text-xs text-danger hover:underline max-[639px]:min-h-11"
        disabled={busy}
        onClick={onRemove}
        data-testid="waitlist-remove-confirm"
      >
        Remove for good
      </button>
    </>
  );
}

RemoveConfirm.propTypes = {
  busy: PropTypes.bool.isRequired,
  keepButtonRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onRemove: PropTypes.func.isRequired,
  onKeep: PropTypes.func.isRequired,
};

/**
 * The panel a waitlist row opens (decision D1): the entry's dates and invitation, then Invite (or Invite again)
 * and Remove behind its two-step confirm. Keyed by entry id by the caller, so its busy, notice and error state
 * never carries from one entry to the next.
 */
function WaitlistPanel({ entry, total, pending, onClose, onInvite, onRemove, onLateError, panelRef }) {
  const { busy: sending, notice, error, invite, remove } = useWaitlistActions(entry, onInvite, onRemove, onLateError);
  // Sending from this panel, or still out from an earlier one for the same entry.
  const busy = sending || pending;
  const [confirming, setConfirming] = useState(false);
  const removeButtonRef = useRef(null);
  const keepButtonRef = useRef(null);
  // Which button takes focus once the confirm step has changed what is on screen; null on first render.
  const focusAfterToggle = useRef(null);

  useEffect(() => {
    if (focusAfterToggle.current === 'confirm') keepButtonRef.current?.focus();
    if (focusAfterToggle.current === 'remove') removeButtonRef.current?.focus();
    focusAfterToggle.current = null;
  }, [confirming]);

  function askToRemove() {
    focusAfterToggle.current = 'confirm';
    setConfirming(true);
  }

  function keepEntry() {
    focusAfterToggle.current = 'remove';
    setConfirming(false);
  }

  // Esc backs out of the confirm step first, and only then closes the panel.
  usePanelEscape({ active: true, panelRef, onEscape: confirming ? keepEntry : onClose });

  return (
    <PanelShell
      title={entry.email}
      subtitle={`Number ${entry.position} of ${total} in the queue`}
      onClose={onClose}
      testIdPrefix="waitlist-panel-shell"
    >
      <PanelSection label="Details">
        <KvList
          items={[
            { label: 'Joined', value: formatDataDateTime(entry.submittedAt), mono: true, testId: 'waitlist-panel-joined' },
            { label: 'Waiting', value: formatWaiting(entry.submittedAt), mono: true, testId: 'waitlist-panel-waiting' },
            { label: 'Invitation', value: invitationText(entry), testId: 'waitlist-invited' },
          ]}
        />
      </PanelSection>
      <PanelSection label="Actions">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-secondary text-xs max-[639px]:min-h-11"
            disabled={busy}
            onClick={invite}
            data-testid="waitlist-invite"
          >
            {entry.invitedAt ? 'Invite again' : 'Invite'}
          </button>
          {confirming ? (
            <RemoveConfirm busy={busy} keepButtonRef={keepButtonRef} onRemove={remove} onKeep={keepEntry} />
          ) : (
            <button
              type="button"
              className={`${textButtonClass} text-xs hover:text-danger max-[639px]:min-h-11`}
              ref={removeButtonRef}
              disabled={busy}
              onClick={askToRemove}
              data-testid="waitlist-remove"
            >
              Remove
            </button>
          )}
        </div>
        {error && (
          <p className="mt-3 text-xs text-danger" role="alert" data-testid="waitlist-action-error">{error}</p>
        )}
        {notice && (
          <p className="mt-3 text-xs text-ink-2" role="status" data-testid="waitlist-notice">{notice}</p>
        )}
      </PanelSection>
    </PanelShell>
  );
}

WaitlistPanel.propTypes = {
  entry: PropTypes.object.isRequired,
  total: PropTypes.number.isRequired,
  pending: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onInvite: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  onLateError: PropTypes.func.isRequired,
  panelRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};

/**
 * A tab opened while an earlier invitation or removal is still out reads a list from before the answer. This reads it
 * once more when those requests have settled, and until then says which rows must stay held. With nothing out it does
 * nothing.
 */
function useCatchUp(readList, onNotRefreshed) {
  const [earlier] = useState(waitlistRequestsSettled);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!earlier) return undefined;
    let live = true;
    earlier.settled
      .then(() => readList({ timeout: REREAD_TIMEOUT_MS }, () => live))
      .catch(() => { if (live) onNotRefreshed(NOT_REFRESHED); })
      .finally(() => { if (live) setDone(true); });
    return () => { live = false; };
  }, [earlier, readList, onNotRefreshed]);

  return (id) => Boolean(earlier) && !done && earlier.ids.has(id);
}

/**
 * The waitlist itself: the first read, the re-read after an invitation, and removal. The ids removed this session are
 * remembered, so a read that was already in flight cannot bring a removed entry back.
 */
function useWaitlistEntries(onCountChange, onNotRefreshed) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // The latest list, and the ids removed this session: a re-read that was already in flight when an entry was
  // removed still carries that entry, and must not bring it back (nor its count).
  const entriesRef = useRef([]);
  const removedIdsRef = useRef(new Set());
  const commit = useCallback((list) => {
    entriesRef.current = list;
    setEntries(list);
  }, []);

  // Reads are numbered as they are sent, and one that answers after a later one has been shown is dropped.
  const sentRef = useRef(0);
  const shownRef = useRef(0);
  const readList = useCallback(async (config, stillWanted = () => true) => {
    sentRef.current += 1;
    const sent = sentRef.current;
    const answer = await getWaitlist(config);
    if (!stillWanted() || sent < shownRef.current) return;
    shownRef.current = sent;
    const list = answer.filter((e) => !removedIdsRef.current.has(e.id));
    commit(list);
    onCountChange(list.length);
  }, [commit, onCountChange]);

  useEffect(() => {
    let live = true;
    readList(undefined, () => live)
      .catch(() => { if (live && shownRef.current === 0) setLoadError(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [readList]);

  const isHeld = useCatchUp(readList, onNotRefreshed);

  const handleInvite = useCallback((entry) => trackWaitlistRequest(entry.id, async () => {
    await inviteWaitlistEntry(entry.id);
    try {
      // The server holds the dates; read them back rather than guessing the expiry on the client.
      await readList({ timeout: REREAD_TIMEOUT_MS });
      return true;
    } catch {
      // The invitation went out; the old dates stay on screen until the next load, and the panel says so.
      return false;
    }
  }), [readList]);

  // The panel of a removed entry closes, and the address goes back to the tab, through the view's effect for a
  // selection that is not on the list: a removal answered after the reader has moved on touches neither.
  const handleRemove = useCallback((entry) => trackWaitlistRequest(entry.id, async () => {
    await removeWaitlistEntry(entry.id);
    removedIdsRef.current.add(entry.id);
    const next = entriesRef.current.filter((e) => e.id !== entry.id);
    commit(next);
    onCountChange(next.length);
  }), [commit, onCountChange]);

  return { entries, loading, loadError, isHeld, handleInvite, handleRemove };
}

/** The queue's columns; the last two are the card's. */
const COLUMNS = [
  {
    key: 'position',
    header: '#',
    width: '.3fr',
    secondary: true,
    cell: (e) => <span className="tabular-nums text-xs text-ink-2">{e.position}</span>,
  },
  {
    key: 'email',
    header: 'Email',
    width: '2fr',
    card: 'title',
    cell: (e) => <span className="block truncate font-medium" title={e.email}>{e.email}</span>,
  },
  {
    key: 'joined',
    header: 'Joined',
    width: '1fr',
    cell: (e) => (
      <span className="tabular-nums text-row text-ink-2">{formatDataDateTime(e.submittedAt)}</span>
    ),
  },
  {
    key: 'waiting',
    header: 'Waiting',
    width: '.8fr',
    secondary: true,
    cell: (e) => <span className="tabular-nums text-row text-ink-2">{formatWaiting(e.submittedAt)}</span>,
  },
  {
    key: 'card-status',
    card: 'status',
    cardOnly: true,
    cell: (e) => <span className="tabular-nums text-row text-ink-2">{formatWaiting(e.submittedAt)}</span>,
  },
  {
    key: 'card-summary',
    card: 'summary',
    cardOnly: true,
    cell: (e) => (
      <span className="tabular-nums text-row text-ink-2">
        {e.position} &middot; joined {formatDataDateTime(e.submittedAt)}
      </span>
    ),
  },
];

/** The pane's heading with the queue's size, and the two exports once there is something to export. */
function WaitlistHeader({ total, onCopy, onDownload }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-baseline gap-2 text-sm font-semibold text-ink">
        Waitlist
        <span className="tabular-nums text-meta font-normal text-ink-3" data-testid="waitlist-total">
          {total === 0 ? '0' : `${total} · oldest first`}
        </span>
      </h2>
      {total > 0 && (
        <div className="flex items-center gap-2 max-[639px]:flex-wrap">
          <button
            type="button"
            className="btn-secondary text-xs max-[639px]:min-h-11"
            onClick={onCopy}
            data-testid="waitlist-copy"
          >
            Copy emails
          </button>
          <button
            type="button"
            className="btn-secondary text-xs max-[639px]:min-h-11"
            onClick={onDownload}
            data-testid="waitlist-csv"
          >
            Download CSV
          </button>
        </div>
      )}
    </div>
  );
}

WaitlistHeader.propTypes = {
  total: PropTypes.number.isRequired,
  onCopy: PropTypes.func.isRequired,
  onDownload: PropTypes.func.isRequired,
};

/**
 * The list side of the tab: the header, search and the queue grid, or what stands in for it. Copy emails and Download
 * CSV act on every entry, not the search result.
 */
function WaitlistListPane({ entries, queue, selectedId, onSelect, onCopied }) {
  const [query, setQuery] = useState('');
  const [copyError, setCopyError] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = useMemo(
    () => (needle === '' ? queue : queue.filter((e) => e.email.toLowerCase().includes(needle))),
    [queue, needle],
  );

  async function copyEmails() {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(waitlistEmailLines(entries));
      onCopied(entries.length === 1 ? 'Copied 1 email.' : `Copied ${entries.length} emails.`);
    } catch {
      setCopyError("Couldn't copy. Use Download CSV instead.");
    }
  }

  function downloadCsv() {
    downloadTextFile('waitlist.csv', waitlistCsv(entries));
  }

  let body;
  if (entries.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-2 p-14 text-center" data-testid="waitlist-empty">
        <p className="text-xl font-extrabold text-ink">No one&apos;s on the waitlist yet</p>
        <p className="text-ctl text-ink-2">
          Sign-ups appear here, oldest first, with the time they joined.
        </p>
      </div>
    );
  } else if (shown.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-2 py-8 text-center" data-testid="waitlist-no-match">
        <p className="text-sm text-ink-2">No one matches.</p>
        <button
          type="button"
          className={`${textButtonClass} underline`}
          onClick={() => setQuery('')}
          data-testid="waitlist-no-match-clear"
        >
          Clear search
        </button>
      </div>
    );
  } else {
    body = (
      <DataGrid
        columns={COLUMNS}
        rows={shown}
        getRowId={(e) => e.id}
        getRowLabel={(e) => `${e.email}, number ${e.position} in the queue, joined ${formatDataDateTime(e.submittedAt)}, `
          + `waiting ${formatWaiting(e.submittedAt)}, ${invitationText(e).toLowerCase()}`}
        selectedId={selectedId}
        onSelect={(e) => onSelect(e.id)}
        testIdPrefix="waitlist"
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 max-[639px]:px-[14px] max-[639px]:py-3" data-testid="waitlist-list-pane">
      <WaitlistHeader total={entries.length} onCopy={copyEmails} onDownload={downloadCsv} />
      {copyError && (
        <p className="text-xs text-danger" role="alert" data-testid="waitlist-copy-error">{copyError}</p>
      )}
      {entries.length > 0 && (
        <DataTools>
          <DataSearch value={query} onChange={setQuery} placeholder="Search email" testId="waitlist-search" />
        </DataTools>
      )}
      {body}
    </div>
  );
}

WaitlistListPane.propTypes = {
  entries: PropTypes.arrayOf(PropTypes.object).isRequired,
  queue: PropTypes.arrayOf(PropTypes.object).isRequired,
  selectedId: PropTypes.number,
  onSelect: PropTypes.func.isRequired,
  onCopied: PropTypes.func.isRequired,
};

/**
 * Operations → People → Waitlist, on the shared Data list-and-panel shell (data-tabs-redesign-plan.md §8).
 *
 * <p>The list is the queue, oldest first (the server's order, never re-sorted): a stable position #, the email, when
 * the address joined and how long it has waited. A row opens a panel ({@code #manage/waitlist/{id}}) with the
 * entry's dates and invitation, <b>Invite</b> / <b>Invite again</b> (which mails a seven-day registration link that
 * skips the early-access cap, once) and <b>Remove</b> behind its two-step confirm. Copy emails and Download CSV act
 * on the whole list, not the search result. A failed load says so, and is not the empty state.
 *
 * @param {object}   props
 * @param {function} props.onCountChange - Called with the total entry count after fetch and after a removal.
 */
export default function WaitlistManagementView({ onCountChange }) {
  const [toast, setToast] = useState(null);
  const clearToast = useCallback(() => setToast(null), []);
  const { selectedId, select, clear } = useHashSelection(TAB);
  const panelRef = useRef(null);
  const { entries, loading, loadError, isHeld, handleInvite, handleRemove } = useWaitlistEntries(onCountChange, setToast);

  // The queue position is the entry's place in the server's oldest-first list, so a search never renumbers it.
  const queue = useMemo(() => entries.map((entry, index) => ({ ...entry, position: index + 1 })), [entries]);
  const selected = queue.find((e) => e.id === selectedId) ?? null;
  const out = useWaitlistPending(selectedId);
  const pending = out || isHeld(selectedId);

  // A selection that is not on the list (a pasted unknown id, or the entry just removed) leaves the address as the
  // bare tab, replacing the entry so Back does not land on a dead one.
  useEffect(() => {
    if (!loading && !loadError && selectedId != null && selected == null) clear({ replace: true });
  }, [loading, loadError, selectedId, selected, clear]);

  if (loading) {
    return <p className="text-sm text-ink-3 animate-pulse">Loading waitlist...</p>;
  }

  if (loadError) {
    return (
      <p className="text-sm text-danger" role="alert" data-testid="waitlist-load-error">
        Couldn&apos;t load the waitlist.
      </p>
    );
  }

  return (
    <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="waitlist-management">
      <DataSplitLayout
        list={(
          <WaitlistListPane
            entries={entries}
            queue={queue}
            selectedId={selected ? selected.id : null}
            onSelect={select}
            onCopied={setToast}
          />
        )}
        panel={selected && (
          <WaitlistPanel
            key={selected.id}
            entry={selected}
            total={entries.length}
            pending={pending}
            onClose={clear}
            onInvite={handleInvite}
            onRemove={handleRemove}
            onLateError={setToast}
            panelRef={panelRef}
          />
        )}
        onClose={clear}
        panelLabel={selected ? `Waitlist entry ${selected.email}` : 'Waitlist entry'}
        backLabel="Waitlist"
        panelRef={panelRef}
        selectionKey={selected ? selected.id : null}
        rowTestIdPrefix="waitlist"
        testId="waitlist-split"
      />
      <SubRegionToast message={toast} onDone={clearToast} />
    </div>
  );
}

WaitlistManagementView.propTypes = {
  onCountChange: PropTypes.func.isRequired,
};
