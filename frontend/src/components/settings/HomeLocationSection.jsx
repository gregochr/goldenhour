import PropTypes from 'prop-types';
import { LANDING_TARGET } from '../../utils/settingsLanding.js';
import { GuideWhy } from '../guide/GuideLink.jsx';
import HomeLookupResult from './HomeLookupResult.jsx';
import PostcodeField from './PostcodeField.jsx';
import { lookupShape } from './lookupPropTypes.js';

/**
 * The Home location section: the saved home's line, the postcode field, what a lookup found, and
 * (as `children`) the local radius measured from it. Deliberately ungated.
 */
export default function HomeLocationSection({
  settings, hasHome, isPro, home, children,
}) {
  const {
    postcode, setPostcode, postcodeRef, homeLineRef, saveButtonRef, lookupResult, lookupError, shownError, lookingUp,
    canLocate, locating, saving, failedSave, handleLookup, handleLocate, handleSave, handleKeyDown,
  } = home;

  return (
    <section>
      <h3 id="settings-home-heading" className="text-xs font-semibold text-ink-3 mb-2">Home location</h3>
      <div>
        {hasHome && !lookupResult && (
          // Focusable only by the save that draws it (see `useHomeLocation`'s `handleSave`), never by Tab.
          <p
            ref={homeLineRef}
            tabIndex={-1}
            className={`text-sm text-ink mb-2 ${LANDING_TARGET}`}
            data-testid="settings-home-current"
          >
            <span className="inline-block w-2 h-2 rounded-full bg-ok mr-1.5" />
            {settings.homePlaceName || settings.homePostcode}
          </p>
        )}
        <PostcodeField
          inputRef={postcodeRef}
          value={postcode}
          setValue={setPostcode}
          onKeyDown={handleKeyDown}
          invalid={Boolean(lookupError)}
          described={Boolean(shownError)}
          onLookup={handleLookup}
          lookingUp={lookingUp}
        />
        {shownError && (
          <p
            id="settings-lookup-error"
            className="text-sm text-danger mt-1"
            role="alert"
            data-testid="settings-lookup-error"
          >
            {shownError}
          </p>
        )}
        {canLocate && (
          <div className="mt-1">
            <button
              type="button"
              className="text-xs text-on underline underline-offset-2 hover:decoration-2 rounded-sm py-1.5 -my-1.5 focus-visible:outline-2 focus-visible:outline-focus aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
              onClick={handleLocate}
              aria-disabled={locating || lookingUp || saving || undefined}
              data-testid="settings-use-location"
            >
              {locating ? 'Locating…' : 'Use my location'}
            </button>
          </div>
        )}
        {lookupResult && (
          <HomeLookupResult result={lookupResult} saving={saving} onSave={handleSave} saveButtonRef={saveButtonRef} />
        )}
        {lookupResult && failedSave === lookupResult && (
          <p className="text-sm text-danger mt-1" role="alert" data-testid="settings-save-home-error">
            Couldn&apos;t save. Try again.
          </p>
        )}

        {children}
        {/* Outside the greyed wrapper: pointer-events-none would make the door unpressable. */}
        {!isPro && <GuideWhy section="settingsRadius" testId="guide-why-radius" />}
      </div>
    </section>
  );
}

HomeLocationSection.propTypes = {
  settings: PropTypes.shape({
    homePlaceName: PropTypes.string,
    homePostcode: PropTypes.string,
  }).isRequired,
  hasHome: PropTypes.bool.isRequired,
  isPro: PropTypes.bool.isRequired,
  home: PropTypes.shape({
    postcode: PropTypes.string.isRequired,
    setPostcode: PropTypes.func.isRequired,
    postcodeRef: PropTypes.object.isRequired,
    homeLineRef: PropTypes.object.isRequired,
    saveButtonRef: PropTypes.object.isRequired,
    lookupResult: lookupShape,
    lookupError: PropTypes.string,
    shownError: PropTypes.string,
    lookingUp: PropTypes.bool.isRequired,
    canLocate: PropTypes.bool.isRequired,
    locating: PropTypes.bool.isRequired,
    saving: PropTypes.bool.isRequired,
    failedSave: lookupShape,
    handleLookup: PropTypes.func.isRequired,
    handleLocate: PropTypes.func.isRequired,
    handleSave: PropTypes.func.isRequired,
    handleKeyDown: PropTypes.func.isRequired,
  }).isRequired,
  children: PropTypes.node.isRequired,
};
