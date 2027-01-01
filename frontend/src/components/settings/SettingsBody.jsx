import PropTypes from 'prop-types';
import AppearanceSetting from '../AppearanceSetting.jsx';
import SubRegionSettingsSection from '../subregions/SubRegionSettingsSection.jsx';
import DangerZoneSection from './DangerZoneSection.jsx';
import DirectionsSection from './DirectionsSection.jsx';
import DriveTimesSection from './DriveTimesSection.jsx';
import EmailsSection from './EmailsSection.jsx';
import HomeLocationSection from './HomeLocationSection.jsx';
import InterestsSection from './InterestsSection.jsx';
import LocalRadiusControl from './LocalRadiusControl.jsx';
import ProfileSection from './ProfileSection.jsx';
import { isProRole } from '../../utils/roles.js';

/**
 * What stands where the sections go while there are none to draw. Directions is the device's own choice, so it is
 * offered here too; with sections it sits between Drive times and Emails, as the guide lists it.
 */
function Unread({ loading }) {
  return (
    <>
      {loading
        ? <p className="text-sm text-ink-3 py-4">Loading…</p>
        : <p className="text-sm text-danger py-4">Failed to load settings.</p>}
      <DirectionsSection />
    </>
  );
}

Unread.propTypes = { loading: PropTypes.bool.isRequired };

/**
 * The Settings view's body: Appearance, then what the read on opening brought — loading, the
 * sections, or the failure. The dialog keeps every piece of state; this only draws it.
 */
export default function SettingsBody({
  record, marketing, deletion, now, focusField, onStackedChange, onSubRegionsSaved, interests, onChooseInterests,
}) {
  const {
    settings, loading, homeWrites, drive, localRadius, home,
  } = record;
  const {
    radius, setRadius, radiusSaving, radiusError, handleRadiusCommit,
  } = localRadius;
  const {
    marketingOptIn, marketingSaving, marketingSaved, marketingError, marketingErrorId, marketingBoxRef,
    handleMarketingChange,
  } = marketing;

  const hasHome = settings?.homePostcode != null;
  const isPro = isProRole(settings?.role);

  return (
    <>
      {/* Appearance is the device's own choice: no request, so it sits OUTSIDE the settings fetch's loading and
          failed branches and works when the fetch fails (Fell F4b). */}
      <AppearanceSetting />
      {loading || !settings ? <Unread loading={loading} /> : (
        <div className="flex flex-col gap-5">
          {/* Profile */}
          <ProfileSection settings={settings} />

          {/* Home location — deliberately ungated.

              The postcode used to sit behind the same Pro gate as the drive times it feeds, on the
              reasoning that it exists FOR those drive times. It no longer does: the masthead's
              light rule is drawn from this postcode too, and its empty state nudges the reader
              here to set one. A nudge that lands on a control the reader cannot operate is a dead
              end, and it would leave the band permanently dim for exactly the accounts the nudge
              is written for. So the split moved one level down — light times free, drive times and
              the local radius Pro — and it is enforced on those two controls individually.

              Nothing was unlocked on the backend by this: `UserSettingsController` has only ever
              carried `@PreAuthorize("isAuthenticated()")`, so `PUT /home` was already open to any
              account. The gate was frontend-only. */}
          <HomeLocationSection settings={settings} hasHome={hasHome} isPro={isPro} home={home}>
            <LocalRadiusControl
              isPro={isPro}
              hasHome={Boolean(settings?.homePostcode)}
              radius={radius}
              saving={radiusSaving}
              failed={radiusError}
              setRadius={setRadius}
              onCommit={handleRadiusCommit}
              saveOnLeave={homeWrites.saveRadiusOnLeave}
            />
          </HomeLocationSection>

          {/* Your sub-regions — drawn only when the server says enforcement is on (it renders nothing
              otherwise, for every role), so with the flag off Settings is exactly what it was. */}
          <SubRegionSettingsSection
            userRole={settings.role}
            autoOpen={focusField === 'subRegions'}
            onStackedChange={onStackedChange}
            onSaved={onSubRegionsSaved}
          />

          {/* Drive Times */}
          <DriveTimesSection
            drive={drive}
            isPro={isPro}
            hasHome={hasHome}
            calculatedAt={settings.driveTimesCalculatedAt}
            now={now}
          />

          {/* What you shoot — every role; night-sky choices are not a Pro feature. */}
          {interests && <InterestsSection interests={interests} onChoose={onChooseInterests} />}

          {/* Directions — every role. */}
          <DirectionsSection />

          {/* Emails — every role. */}
          <EmailsSection
            boxRef={marketingBoxRef}
            checked={marketingOptIn}
            saving={marketingSaving}
            saved={marketingSaved}
            failed={marketingError}
            errorId={marketingErrorId}
            onChange={handleMarketingChange}
          />
          {!isPro && (
            <p className="text-center text-ink-2 text-ctl">
              Your postcode sets your light times. Pro accounts also get drive times from home.
            </p>
          )}

          <DangerZoneSection deletion={deletion} />
        </div>
      )}
    </>
  );
}

SettingsBody.propTypes = {
  /** What `useHomeRecord` returns. */
  record: PropTypes.shape({
    settings: PropTypes.shape({
      role: PropTypes.string,
      homePostcode: PropTypes.string,
      driveTimesCalculatedAt: PropTypes.string,
    }),
    loading: PropTypes.bool.isRequired,
    homeWrites: PropTypes.shape({ saveRadiusOnLeave: PropTypes.func.isRequired }).isRequired,
    drive: PropTypes.object.isRequired,
    localRadius: PropTypes.shape({
      radius: PropTypes.number,
      setRadius: PropTypes.func.isRequired,
      radiusSaving: PropTypes.bool.isRequired,
      radiusError: PropTypes.bool.isRequired,
      handleRadiusCommit: PropTypes.func.isRequired,
    }).isRequired,
    home: PropTypes.object.isRequired,
  }).isRequired,
  /** What `useMarketingConsent` returns. */
  marketing: PropTypes.shape({
    marketingOptIn: PropTypes.bool.isRequired,
    marketingSaving: PropTypes.bool.isRequired,
    marketingSaved: PropTypes.bool.isRequired,
    marketingError: PropTypes.bool,
    marketingErrorId: PropTypes.string.isRequired,
    marketingBoxRef: PropTypes.object.isRequired,
    handleMarketingChange: PropTypes.func.isRequired,
  }).isRequired,
  deletion: PropTypes.object.isRequired,
  now: PropTypes.number,
  focusField: PropTypes.oneOf(['postcode', 'subRegions']),
  onStackedChange: PropTypes.func.isRequired,
  onSubRegionsSaved: PropTypes.func,
  interests: PropTypes.object,
  onChooseInterests: PropTypes.func,
};
