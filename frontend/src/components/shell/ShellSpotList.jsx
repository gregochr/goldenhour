import React from 'react';
import PropTypes from 'prop-types';
import WindowSpotSheet from '../WindowSpotSheet.jsx';

/**
 * The shell's Map spot list (`shell-app-split-plan.md` W12): the dialog only. The shell owns its state and its mount
 * condition, `sheetCard`, so the dialog goes where it always went.
 */
export default function ShellSpotList({
  sheetCard, sheetCardShown, sheetScope, isMobile, reachLens, typesByName, searchSeed, guideModal, openSheetLayer,
}) {
  return (
    <WindowSpotSheet
      key={sheetCard.key}
      card={sheetCardShown}
      // The sheet inherits the MAP's tier and rating floor, and on a phone it is a bottom sheet (the Map's phone
      // dialog shape, not the centred modal). Its own changes to either are local and die with the dialog.
      presentation={isMobile ? 'sheet' : 'modal'}
      barTierId={sheetScope.tierId}
      barFloorId={sheetScope.floorId}
      ratedOnly={sheetScope.ratedOnly}
      ruledOutKeys={sheetScope.ruledOutKeys ?? null}
      warnIds={sheetScope.warnIds ?? null}
      // A boolean, never the role — plan §5c's rule that `role` enters this arm at the provider
      // and stops there. The sheet's reach control is the same PRO control the bar is (§7), so
      // it takes the same lock; the rating floor and the type are not gated at all.
      reachLocked={reachLens.locked}
      typesByName={typesByName}
      // ⚠️ The same one-layer-per-press predicate its sibling layers carry. Search is refused while anything is
      // stacked (`stackedOverLayer` counts this sheet), so nothing can sit over this one but the guide, and with
      // two layers standing the guide opens its full page in a new tab instead of a third layer. Kept in the
      // shared shape because `WindowSpotSheet` derives `stacked` from it, and those two must never come apart.
      escapeEnabled={searchSeed == null && !guideModal}
      onClose={() => openSheetLayer(null)}
      // A row selects the place IN PLACE on the Map it came from and closes the list: not `openMapTab`, which
      // would re-door the Map (and rewrite its lens). The callout is no Back layer, so it stacks freely over
      // what is left.
      onOpenSpot={(spot) => { const pick = sheetScope.onPick; openSheetLayer(null); pick?.(spot); }}
    />
  );
}

ShellSpotList.propTypes = {
  sheetCard: PropTypes.object.isRequired,
  sheetCardShown: PropTypes.object.isRequired,
  sheetScope: PropTypes.object.isRequired,
  isMobile: PropTypes.bool.isRequired,
  reachLens: PropTypes.object.isRequired,
  typesByName: PropTypes.instanceOf(Map).isRequired,
  searchSeed: PropTypes.string,
  guideModal: PropTypes.bool,
  openSheetLayer: PropTypes.func.isRequired,
};
