import PropTypes from 'prop-types';
import SubRegionPicker from './SubRegionPicker.jsx';
import SubRegionSaveConfirm from './SubRegionSaveConfirm.jsx';
import SubRegionToast from './SubRegionToast.jsx';
import SubRegionProLine from './SubRegionProLine.jsx';
import SubRegionHeader from './SubRegionHeader.jsx';
import SubRegionPicks from './SubRegionPicks.jsx';
import SubRegionInline from './SubRegionInline.jsx';
import SubRegionSaveActions from './SubRegionSaveActions.jsx';
import SubRegionError from './SubRegionError.jsx';
import SubRegionLiveStatus from './SubRegionLiveStatus.jsx';
import SubRegionPickerSheet from './SubRegionPickerSheet.jsx';
import SubRegionSheetHeader from './SubRegionSheetHeader.jsx';
import SubRegionSheetFooter from './SubRegionSheetFooter.jsx';
import SubRegionConfirmModal from './SubRegionConfirmModal.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useSubRegionState } from '../../hooks/useSubRegionState.js';
import { useSubRegionSave } from '../../hooks/useSubRegionSave.js';
import { useSettingsStacked } from '../../hooks/useSettingsStacked.js';
import { useReturnFocusToOpener } from '../../hooks/useReturnFocusToOpener.js';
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
 * <p>After a successful PUT the SWR cache is cleared ({@code persistSubRegions}) and {@code onSaved} asks
 * the app to refetch the briefing and forecasts. A 409 {@code SUB_REGIONS_LOCKED} closes the dialog,
 * refetches, and the status line then states when the reader can next change.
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
    openPicker, discardPicker, collapse, accept, reread,
  } = useSubRegionState({ userRole, autoOpen });
  const {
    confirming, setConfirming, busy, toast, clearToast, doSave, save,
  } = useSubRegionSave({ draft, accept, collapse, reread, setError, onSaved });
  const layout = sectionLayout(state, { expanded, isMobile, confirming });
  useSettingsStacked(onStackedChange, layout.overlayOpen);
  const openerRef = useReturnFocusToOpener(expanded, returnFocusRef);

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
  const onSave = () => save(facts);
  const keepEditing = () => setConfirming(false);

  function closePicker() {
    setConfirming(false);
    discardPicker();
  }

  const picker = (
    <SubRegionPicker
      {...pickerSettings(state, facts)}
      showCount={!layout.sheetOpen}
      value={draft}
      onChange={setDraft}
      testIdPrefix="sub-regions-picker"
    />
  );
  const confirmProps = { ...confirmWords(state, facts), onConfirm: doSave, onKeepEditing: keepEditing, busy };
  const actions = (
    <SubRegionSaveActions
      showCancel={!layout.firstChoice} canSave={canSave} busy={busy} onCancel={closePicker} onSave={onSave}
    />
  );

  return (
    <section ref={sectionRef} data-testid="sub-regions-section">
      <SubRegionHeader
        openerRef={openerRef}
        showOpen={layout.showOpen}
        buttonLabel={facts.buttonLabel}
        onOpen={openPicker}
        showDone={layout.showDone && readOnly}
        onClose={closePicker}
      />

      {layout.showPicks && <SubRegionPicks picks={state.picks} />}

      <SubRegionLiveStatus line={statusLine} />

      <SubRegionError message={error} testId="sub-regions-error" className="mt-2" hidden={layout.sheetOpen} />

      {layout.desktopInline && <SubRegionInline picker={picker} actions={actions} showActions={!readOnly} />}
      {layout.phoneInline && <SubRegionInline picker={picker} actions={actions} showActions />}

      {layout.sheetOpen && (
        <SubRegionPickerSheet
          confirming={confirming}
          onClose={closePicker}
          header={<SubRegionSheetHeader statusLine={statusLine} count={draft.length} limit={state.limit} read={readOnly} />}
          footer={<SubRegionSheetFooter readOnly={readOnly} canSave={canSave} busy={busy} onClose={closePicker} onSave={onSave} />}
          error={<SubRegionError message={error} testId="sub-regions-sheet-error" />}
          picker={picker}
          confirm={<SubRegionSaveConfirm {...confirmProps} stacked />}
        />
      )}

      {layout.confirmModal && (
        <SubRegionConfirmModal onClose={keepEditing}>
          <SubRegionSaveConfirm {...confirmProps} stacked={false} />
        </SubRegionConfirmModal>
      )}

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
