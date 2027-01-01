import React from 'react';
import PropTypes from 'prop-types';
import AuroraBannerRoot from '../AuroraBannerRoot.jsx';
import NlcSightingBanner from '../NlcSightingBanner.jsx';
import RewindPill from '../RewindPill.jsx';
import BackendDownBanner from './BackendDownBanner.jsx';
import { isProRole } from '../../utils/roles.js';

/**
 * The banner block above {@code <main>} (shell-app-split-plan.md, step A9): the admin's rewind pill, then the banners
 * box holding, in order, the backend-down notice, the aurora banner and the sighting slot. Its root is the inert {@code div} itself, so the page's DOM is
 * unchanged by the extraction. It is rendered INSIDE {@code WindowFirstBriefingProvider}, which {@code AuroraBannerRoot}
 * reads; the session notice and its slot stay beside it in {@code AppScreen}.
 *
 * <p>Everything in it is covered by the map view, so it is inert while the view stands (the screen column is made
 * inert by the shell; this block and the footer sit outside it).
 *
 * @param {object} props the component props
 * @param {boolean} props.mapViewOpen whether the map view is open over the page
 * @param {boolean} props.mapOffered whether the map is offered at all (a forecast, or a real alert)
 * @param {boolean} props.isAdmin whether the reader is an admin
 * @param {?string} props.role the signed-in reader's role
 * @param {?{to: string}} props.rewind the admin's rewind, if any
 * @param {boolean} props.isDown whether the backend's health stream reports DOWN
 * @param {{handleAuroraViewOnMap: function, openOperations: function}} props.doors the aurora banner's two doors,
 *   as {@code useBannerDoors} returns them
 * @returns {React.ReactElement} the banner block
 */
export default function AppBannerBlock({ mapViewOpen, mapOffered, isAdmin, role, rewind, isDown, doors }) {
  return (
    <div inert={mapViewOpen} data-testid="app-banner-block">
      {isAdmin && rewind && <RewindPill rewind={rewind} />}
      {/* The cap is the shell's WRAP_MAX_WIDTH (1080px) plus this box's own px-4, so the banners' inner width matches
          the page frame inside <main>'s px-4 at every width. */}
      <div className="wf-banners max-w-[calc(1080px+2rem)] mx-auto px-4 mt-4">
        {isDown && <BackendDownBanner />}
        {/* The banner's two doors, each WITHHELD when it would lead nowhere (the dead-control ban): the
            Map tab when it is offered at all (a forecast, or a real alert - `auroraTabOn`), and
            Operations for a SIMULATED alert, which has no map (`utils/auroraTab.js`), for an admin. */}
        <AuroraBannerRoot
          onViewOnMap={mapOffered ? doors.handleAuroraViewOnMap : undefined}
          onOpenSimulated={isAdmin ? doors.openOperations : undefined}
        />
        <div className="mt-2">
          {/* Inert: the window-first Plan has no Map tab to switch to and no route to give it. */}
          <NlcSightingBanner eligible={isProRole(role)} />
        </div>
      </div>
    </div>
  );
}

AppBannerBlock.propTypes = {
  mapViewOpen: PropTypes.bool.isRequired,
  mapOffered: PropTypes.bool.isRequired,
  isAdmin: PropTypes.bool.isRequired,
  role: PropTypes.string,
  rewind: PropTypes.shape({ to: PropTypes.string.isRequired }),
  isDown: PropTypes.bool.isRequired,
  doors: PropTypes.shape({
    handleAuroraViewOnMap: PropTypes.func.isRequired,
    openOperations: PropTypes.func.isRequired,
  }).isRequired,
};
