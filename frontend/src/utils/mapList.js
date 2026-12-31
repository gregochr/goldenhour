/** The Map's List: what it holds, how many places that is, and the press that opens it (M3). */
import { heatSpotKey } from './heatSpots.js';
import { isDarkSkyLocation } from './locationPredicates.js';
import { ANY_TIER_ID, tierById } from './reachLens.js';
import { ANY_TYPE_ID, browseSpots, listedSpots } from './windowSpotBrowse.js';
import { placesOf } from './windowFirstSpots.js';
import { foreignModalOver } from './mapForeignModal.js';

/**
 * The places the Map holds in scope, as {@code heatSpotKey}s: the scope segment, the door's or Find's named-spot lens,
 * the subject and dark-sky filters. The rating floor and the drive tier are NOT in it: the list opens on them, gates
 * on reach itself (the Plan's rule, so a place with no drive time yet stays) and its own controls may loosen them.
 * A plain function read at press time.
 */
function mapListScopeKeys({
  heatOffered, heatArea, heat, typeFiltered, focusLensNames, darkSkyFilter,
}) {
  const areaKeys = heatOffered && heatArea ? new Set((heat?.areaSpots || []).map(heatSpotKey)) : null;
  const keys = new Set();
  for (const loc of typeFiltered) {
    const key = heatSpotKey(loc);
    if (areaKeys && !areaKeys.has(key)) continue;
    if (focusLensNames && !focusLensNames.has(loc.name)) continue;
    if (darkSkyFilter && !isDarkSkyLocation(loc)) continue;
    keys.add(key);
  }
  return keys;
}

/** The Map's drive tier as the sheet's tier id: the effective tier, Any where it is not applied. */
const mapListTierId = (effectiveDriveTimeFilter) => (
  effectiveDriveTimeFilter > 0 ? String(effectiveDriveTimeFilter) : ANY_TIER_ID
);

/** The places the weather ruled out, as {@code heatSpotKey}s: the list shows them as Poor. */
const ruledOutKeysOf = (ruledOutLocations) => new Set((ruledOutLocations ?? []).map(heatSpotKey));

/**
 * How many places the list shows first: the card's spots in the Map's scope, at the Map's own rating floor and drive
 * tier (the very call the sheet opens with), so the phone row's "See all N" is the number the list then prints.
 */
function mapListSpotCount(args) {
  const { selectedCard, minStars, effectiveDriveTimeFilter } = args;
  if (!selectedCard) return 0;
  const keys = mapListScopeKeys(args);
  const inScope = listedSpots(selectedCard, true, ruledOutKeysOf(args.ruledOutLocations)).filter((spot) => keys.has(
    heatSpotKey({ id: spot.locationId, name: spot.locationName }),
  ));
  return placesOf(browseSpots({
    spots: inScope,
    limitMinutes: tierById(mapListTierId(effectiveDriveTimeFilter))?.limitMinutes ?? null,
    ratingFloorId: String(minStars),
    typeId: ANY_TYPE_ID,
    typesByName: null,
    measured: Boolean(selectedCard.reachMeasured),
  })).length;
}

/**
 * Opens the shell's ranked list for the window on screen. Stands down while a dialog from outside this pane is over
 * it (the one predicate every Map dismissal rule reads), and the shell refuses it over any other layer, which is the
 * depth cap. Desktop and tablet close this pane's menus and warning panel; the phone leaves its Windows section open
 * under the sheet so focus has a row to return to.
 */
function pressMapList(args) {
  const {
    onOpenList, selectedCard, mapPaneRef, warnApplies, warnCoverage, minStars, effectiveDriveTimeFilter,
    selectMapLocation, askPlaceName, isMobile, setOpenMapMenu, setOpenWarningId, setBestBetKey,
  } = args;
  if (!onOpenList || !selectedCard) return;
  if (foreignModalOver(mapPaneRef.current)) return;
  const opened = onOpenList({
    key: selectedCard.key,
    // A night's card is the map's own: the shell has no window card for it.
    card: selectedCard.isNight ? selectedCard : null,
    spotKeys: mapListScopeKeys(args),
    // The places inside the picked-out warning, so the list can put them first under their own heading.
    warnIds: warnApplies ? (warnCoverage?.ids ?? null) : null,
    // The stored floor, already one of the filters' three; the sheet reads Any's '1' as no floor.
    floorId: String(minStars),
    ratedOnly: true,
    ruledOutKeys: ruledOutKeysOf(args.ruledOutLocations),
    tierId: mapListTierId(effectiveDriveTimeFilter),
    onPick: (spot) => selectMapLocation(askPlaceName(spot.locationId, spot.locationName)),
  });
  if (opened && !isMobile) {
    setOpenMapMenu(null);
    setOpenWarningId(null);
    setBestBetKey(null);
  }
}

/**
 * The List's two entry points over this render's values. Both read them at press time.
 *
 * @returns {{mapListSpotCount: function(): number, pressMapList: function(): void}}
 */
export function buildMapList(args) {
  return {
    mapListSpotCount: () => mapListSpotCount(args),
    pressMapList: () => pressMapList(args),
  };
}
