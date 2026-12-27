import PropTypes from 'prop-types';
import SubRegionPicker from './SubRegionPicker.jsx';
import SubRegionDialogs from './SubRegionDialogs.jsx';
import SubRegionToast from './SubRegionToast.jsx';
import SubRegionProLine from './SubRegionProLine.jsx';
import SubRegionHeader from './SubRegionHeader.jsx';
import SubRegionPicks from './SubRegionPicks.jsx';
import SubRegionInline from './SubRegionInline.jsx';
import SubRegionError from './SubRegionError.jsx';
import SubRegionLiveStatus from './SubRegionLiveStatus.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useSubRegionState } from '../../hooks/useSubRegionState.js';
import { useSubRegionSave } from '../../hooks/useSubRegionSave.js';
import { useSettingsStacked } from '../../hooks/useSettingsStacked.js';
import { useSubRegionFocus } from '../../hooks/useSubRegionFocus.js';
import {
  confirmWords, pickerSettings, sectionFacts, sectionIsDrawn, sectionLayout,
} from '../../utils/subRegionFacts.js';

const NOOP = () => {};

/**
 * The Settings dialog's "Your sub-regions" section (sub-regions-plan §5.4 S4; design handoff A4, A5, A6).
 *
 * <p><b>Drawn only when the server says {@code enforced}</b> (plan D9): with the flag off it renders
 * nothing at all, for every role, so Settings is what it was. An Admin has no section and no request.
 * A Pro reader sees one line, "Pro covers every sub-region". A Lite reader sees their picks and the
 * status line for their status; Change (or View while locked) opens the picker, inline on desktop and in
 * a bottom sheet on a phone ({@code useIsMobile}), so desktop and tablet are unchanged by the phone work.
 *
 * <p>Every rule comes from the GET: status, dates, the limit, {@code overLimit}. The client only chooses
 * which of the server's states it is looking at. While locked with room under the limit the picker still
 * lets the reader add (plan §4.3: nothing is swapped out), passing the held picks as {@code lockedIds}.
 * Over a lowered limit it allows removals only.
 *
 * <p><b>The confirmation</b> appears only when the save will stamp a lock: status {@code OPEN} and at least
 * one pick removed. Its date is the server's {@code nextChangeOnIfSavedToday}. On desktop it is a stacked
 * {@code Modal} over Settings; on a phone it replaces the picker's own sheet content, so the page never
 * holds more than two dialogs.
 *
 * <p><b>While a save is out</b> nothing starts a new edit: the confirmation, Cancel and the opening button are
 * held and a tick is ignored. Leaving (✕, Back, closing Settings) is still allowed.
 *
 * <p>After a successful PUT the SWR cache is cleared ({@code persistSubRegions}) and {@code onSaved} asks
 * the app to refetch the briefing and forecasts. A 409 {@code SUB_REGIONS_LOCKED} closes the dialog; any other
 * 409 keeps the picker open with the reader's picks where they can still be saved. After a lock the status line
 * states when the reader can next change.
 *
 * @param {object} props
 * @param {string} props.userRole the reader's role (from the settings read)
 * @param {(stacked: boolean) => void} [props.onStackedChange] told when a dialog opens over Settings, so
 *   Settings can mark itself stacked
 * @param {() => void} [props.onSaved] told after a successful save, so the app refetches
 * @param {boolean} [props.autoOpen] the dialog was opened for this section (the Map's "Choose / Change / Add a
 *   sub-region" buttons): once the state has loaded, scroll to the section and open the picker, once
 */
export default function SubRegionSettingsSection({
  userRole, onStackedChange = NOOP, onSaved = NOOP, autoOpen = false,
}) {
  const isMobile = useIsMobile();
  const {
    state, draft, setDraft, expanded, error, setError, sectionRef, returnFocusRef,
    openPicker, discardPicker, collapse, accept, read,
  } = useSubRegionState({ userRole, autoOpen });
  const {
    confirming, setConfirming, keepEditing, abandon, busy, toast, clearToast, confirm, save,
  } = useSubRegionSave({ state, draft, accept, read, collapse, setError, onSaved });
  const layout = sectionLayout(state, { expanded, isMobile, confirming });
  useSettingsStacked(onStackedChange, layout.overlayOpen);
  const focus = useSubRegionFocus({
    pickerOpen: Boolean(layout.firstChoice || expanded), sheetOpen: Boolean(layout.sheetOpen), confirming, isMobile,
    returnFocusRef, openPicker,
  });

  if (!sectionIsDrawn(userRole, state)) return null;

  if (state.status === 'NOT_APPLICABLE') {
    return (
      <section data-testid="sub-regions-section">
        <SubRegionProLine />
      </section>
    );
  }

  const facts = sectionFacts(state, draft, expanded);
  const { readOnly, canSave, statusLine } = facts;
  const onSave = () => void save(facts);
  const cancel = () => { if (!busy) closePicker(); };

  function closePicker() {
    abandon();
    setConfirming(false);
    discardPicker();
  }

  const picker = (
    <SubRegionPicker
      {...pickerSettings(state, facts)}
      showCount={!layout.sheetOpen}
      value={draft}
      onChange={busy ? NOOP : setDraft}
      testIdPrefix="sub-regions-picker"
    />
  );
  const confirmProps = {
    ...confirmWords(state, facts), onConfirm: () => void confirm(), onKeepEditing: keepEditing, busy,
  };
  const actions = { showCancel: !layout.firstChoice, canSave, busy, onCancel: cancel, onSave };

  return (
    <section ref={sectionRef} data-testid="sub-regions-section">
      <SubRegionHeader
        openerRef={focus.openerRef}
        headingRef={focus.headingRef}
        held={busy}
        showOpen={layout.showOpen}
        buttonLabel={facts.buttonLabel}
        onOpen={focus.open}
        showDone={layout.showDone && readOnly}
        onClose={closePicker}
      />

      {layout.showPicks && <SubRegionPicks picks={state.picks} />}

      <SubRegionLiveStatus line={statusLine} />

      <SubRegionError message={error} testId="sub-regions-error" className="mt-2" hidden={layout.sheetOpen} />

      {layout.desktopInline && <SubRegionInline picker={picker} actions={actions} showActions={!readOnly} />}
      {layout.phoneInline && <SubRegionInline picker={picker} actions={actions} showActions />}

      <SubRegionDialogs
        layout={layout}
        confirming={confirming}
        confirmProps={confirmProps}
        onClose={closePicker}
        header={{ statusLine, count: draft.length, limit: state.limit, read: readOnly }}
        footer={{ readOnly, canSave, busy, onClose: closePicker, onCancel: cancel, onSave, saveRef: focus.saveRef }}
        error={error}
        picker={picker}
      />

      <SubRegionToast message={toast} onDone={clearToast} />
    </section>
  );
}

SubRegionSettingsSection.propTypes = {
  userRole: PropTypes.string,
  onStackedChange: PropTypes.func,
  onSaved: PropTypes.func,
  autoOpen: PropTypes.bool,
};
