import {
  useState,
} from 'react';
import PropTypes from 'prop-types';
import Modal from './shared/Modal';
import useBackLayer from '../hooks/useBackLayer.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useGuide } from '../context/GuideContext.jsx';
import SettingsBody from './settings/SettingsBody.jsx';
import SettingsHeader from './settings/SettingsHeader.jsx';
import { RefreshResult, RefreshSpinner } from './settings/RefreshViews.jsx';
import useAccountDeletion from '../hooks/useAccountDeletion.js';
import useFocusLanding from '../hooks/useFocusLanding.js';
import useHomeRecord from '../hooks/useHomeRecord.js';
import useMinuteClock from '../hooks/useMinuteClock.js';
import useMarketingConsent, { useMarketingRefocus } from '../hooks/useMarketingConsent.js';

/**
 * Settings modal — user profile, home postcode, and drive time management.
 */
export default function UserSettingsModal({
  onClose, onDriveTimesRefreshed, startSettingsRead, onHomeSaved, onDriveTimesRecalculated,
  focusField = null, restoreFocusFallback = null,
  onSignOut = undefined, onSubRegionsSaved = undefined, interests = undefined, onChooseInterests = undefined,
}) {
  // True while a sub-region dialog (the phone picker sheet, or the save confirmation) is over this one:
  // `Modal`'s `stacked` then makes this layer inert so only one dialog is ever THE modal.
  const [subRegionsStacked, setSubRegionsStacked] = useState(false);
  // The guide as a dialog over this one (G2): the same stacked protocol as the sub-region layer.
  const { openGuide, guideModal } = useGuide();
  const stacked = subRegionsStacked || guideModal;
  const isMobile = useIsMobile();
  // Marketing-email consent. Seeded ONLY from the settings read, never from `AuthContext`.
  const marketing = useMarketingConsent();
  const {
    setMarketingOptIn, marketingSaving, marketingBoxRef, marketingRefocusRef, marketingSavingRef,
  } = marketing;
  // Where focus goes when a step of this dialog removes the control the reader pressed.
  const { viewRef, setFocusRequest } = useFocusLanding();
  // Deleting the account. Its state lives here, above the views that replace the body.
  const deletion = useAccountDeletion({ setFocusRequest, onSignOut });
  const { deleting } = deletion;
  // The one server record of the reader's home, and everything that reads or writes it.
  const record = useHomeRecord({
    setFocusRequest, marketingSavingRef, setMarketingOptIn, startSettingsRead, onDriveTimesRefreshed,
    onDriveTimesRecalculated, onHomeSaved, focusField,
  });
  const {
    refreshing, refreshResult, refreshStatusRef, refreshDismissRef, refreshResultId, dismissRefreshResult,
  } = record.drive;
  const now = useMinuteClock();

  useMarketingRefocus(marketingSaving, marketingRefocusRef, marketingBoxRef);

  /**
   * The × and the backdrop, refused while a delete is out: closing then would drop a 403, 409 or
   * 429 on the floor with nobody to read it, and the reader would not know whether the account
   * had gone. (A 204 signs out whether or not the dialog is open.)
   */
  const closeUnlessDeleting = () => {
    if (!deleting) onClose();
  };

  /**
   * The Back button. The spinner, the result view and the body are all ONE `Modal` instance, so this is ONE
   * registration that never unregisters between them: Back closes Settings from the body AND from the result
   * view (not just the result), and is absorbed (`block`) while the drive-time spinner is up or a delete is
   * in flight, read live through the layer's in-place update. Registered here rather than through `Modal`'s
   * `back` because each view hands `Modal` a different `onClose`.
   */
  useBackLayer({ open: true, onBack: onClose, mode: refreshing || deleting ? 'block' : 'close' });

  // ⚠️ The three views below share ONE `Modal` (same type, same place in the tree — the dialog
  // root keeps its identity, which is right), so without a `key` on each view's first element React
  // reconciles one view's nodes INTO the next by position. Found by this component's own test: the
  // spinner's focused status `<p>` survived as the result's `<p>` — still focused, its `tabindex`
  // stripped. jsdom leaves focus there; the browsers do not (measured: removing `tabindex` from a
  // focused element sends focus to `<body>` at once in Chromium, within a few frames in WebKit and
  // Firefox), so the reader was on `<body>` again while the landing effect, having seen focus
  // still on the reused node, stood down. The keys make every view change a replacement, which is
  // what the landings assume.
  // The three views' first elements are different components, so React replaces them without the keys
  // too. The keys keep that true if one wrapper is ever shared between them.

  // Blocking spinner during drive time refresh. Its status line is the one thing in it that can
  // hold focus, and it is where the reader lands — see `useDriveTimeRefresh`.
  if (refreshing) {
    return (
      <Modal
        label="Calculating drive times"
        restoreFocusFallback={restoreFocusFallback}
        data-testid="settings-modal"
      >
        <RefreshSpinner key="refresh-spinner" viewRef={viewRef} statusRef={refreshStatusRef} />
      </Modal>
    );
  }

  // Success flash after refresh
  if (refreshResult) {
    return (
      <Modal
        label="Drive times updated"
        onClose={dismissRefreshResult}
        closeOnEscape
        restoreFocusFallback={restoreFocusFallback}
        data-testid="settings-modal"
      >
        <RefreshResult
          key="refresh-result"
          viewRef={viewRef}
          dismissRef={refreshDismissRef}
          resultId={refreshResultId}
          locationsUpdated={refreshResult.locationsUpdated}
          onDismiss={dismissRefreshResult}
        />
      </Modal>
    );
  }

  return (
    <Modal
      label="Settings"
      onClose={closeUnlessDeleting}
      // Escape does what the × does (a delete in flight still refuses, via `closeUnlessDeleting`).
      // It is withheld while the sub-region sheet or its save confirmation is over this dialog: that
      // layer's own Escape closes it first, and `Modal` requires a stacked layer to stand down or one
      // press would answer both. The desktop inline picker is not a dialog, so Escape closes Settings.
      closeOnEscape={!stacked}
      // The dialog is already four sections tall and the open danger zone adds a field, an error
      // line and two buttons: on a short or keyboard-shortened phone the centred panel would clip
      // at both ends with no way to scroll. `Modal`'s root is a definite-height flex box, so
      // `max-h-full` caps the panel and `overflow-y-auto` scrolls the rest. On a phone the panel does
      // not scroll: the body below does, so the header (and its ×) can never be scrolled off screen
      // by the sub-region picker's `scrollIntoView`.
      className={isMobile ? 'max-h-full' : 'max-h-full overflow-y-auto'}
      stacked={stacked}
      restoreFocusFallback={restoreFocusFallback}
      data-testid="settings-modal"
    >
      <SettingsHeader
        key="settings"
        viewRef={viewRef}
        isMobile={isMobile}
        openGuide={openGuide}
        onClose={closeUnlessDeleting}
      />

      {/* The body is ALWAYS wrapped in the same div: a phone rotated to landscape crosses 639px, and swapping a
          Fragment for a div at that moment would remount everything inside (the sub-region section would
          refetch, lose its draft and reopen its picker). On a phone the div is the scroller; elsewhere
          `contents` removes its box, so the layout is the one it always was. */}
      <div
        className={isMobile ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain' : 'contents'}
        data-testid="settings-body"
      >
        <SettingsBody
          record={record}
          marketing={marketing}
          deletion={deletion}
          now={now}
          focusField={focusField}
          onStackedChange={setSubRegionsStacked}
          onSubRegionsSaved={onSubRegionsSaved}
          interests={interests}
          onChooseInterests={onChooseInterests}
        />
      </div>
    </Modal>
  );
}

UserSettingsModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onDriveTimesRefreshed: PropTypes.func,
  /**
   * Called as the dialog's own read of `GET /api/user/settings` starts, once per opening; it
   * returns the function the read's answer is reported through when it lands. `App`'s
   * `useReaderSettings` numbers the read by when it was asked and drops its answer if a newer one
   * has been applied by then; otherwise a home, or its drive times, changed elsewhere — on another
   * device, by the nightly drive-time job, or by a save whose response was lost — reach the page
   * here, and only a real change moves anything.
   */
  startSettingsRead: PropTypes.func,
  /**
   * Called with the settings a successful postcode save leaves — its response, carrying the
   * lookup's place name the save itself does not resolve. Not on a close, a failed save, a radius
   * save (which nothing on the page reads). `useReaderSettings` compares it with
   * its record, so re-saving the same postcode moves nothing.
   */
  onHomeSaved: PropTypes.func,
  /** Called with a successful drive-time recalculation's new stamp, and at no other time. */
  onDriveTimesRecalculated: PropTypes.func,
  /**
   * Field to focus once settings load: `'postcode'`, or `'subRegions'` (scrolls to the sub-region section and opens
   * its picker once that has loaded), or null to open normally.
   */
  focusField: PropTypes.oneOf(['postcode', 'subRegions']),
  /**
   * Returns the element to hand focus to on close when the control that opened this dialog has
   * gone — `Modal`'s opt-in of the same name. `App` passes one only for the masthead nudge, whose
   * button a saved postcode can replace while this dialog is still open.
   */
  restoreFocusFallback: PropTypes.func,
  /**
   * Called when the reader's session is over — their account was deleted (204), or the credentials
   * it was signed in with changed under it (401). `App` passes `logout`. Awaited, but nothing here
   * waits on its result: the page drops this dialog when the session goes.
   */
  onSignOut: PropTypes.func,
  /** Called after a sub-region save lands, so the app refetches the briefing and forecasts (S4). */
  onSubRegionsSaved: PropTypes.func,
  /** What the reader shoots, as the page holds it; the section is drawn only with it. */
  interests: PropTypes.shape({
    nightSkyEvents: PropTypes.bool.isRequired,
    darkSkyNights: PropTypes.bool.isRequired,
  }),
  onChooseInterests: PropTypes.func,
};
