import React from 'react';
import PropTypes from 'prop-types';
import MapScreen from '../MapScreen.jsx';
import MapScreenFind from './MapScreenFind.jsx';
import MapScreenOrigin from './MapScreenOrigin.jsx';
import MapScreenOriginFact from './MapScreenOriginFact.jsx';
import { MapListContext } from '../../context/MapListContext.jsx';

/** The map view. */
export default function ShellMapLayer({
    overtakenNonce, overtakenAnswerId, overtake, mapOpen, closeMapAnimated, stackedOverLayer, searchSeed, guideModal,
    askSheetShown, closeMap, handleMapRoute, mapTitleRef, dockEdge, mapNote, setMapNote, isMobile, openFind,
    homePlace, setOrigin, askFields, mapListDoor, mapPane,
  }) {
  return (
    <>
        <MapScreen
          askOvertaken={overtakenNonce}
          askOvertakenAnswer={overtakenAnswerId}
          overtakeAsk={overtake}
          open={mapOpen}
          onClose={closeMapAnimated}
          // The scrim closes the view only when nothing is stacked over it: a press that lands there while a sheet or
          // Find stands belongs to that layer's own backdrop.
          onScrimPress={() => {
            if (stackedOverLayer || searchSeed != null || guideModal || askSheetShown) return;
            closeMap();
          }}
          onRoute={handleMapRoute}
          titleRef={mapTitleRef}
          right={dockEdge}
          note={mapNote}
          onDismissNote={() => setMapNote(null)}
          phone={isMobile}
          find={<MapScreenFind isMobile={isMobile} openFind={openFind} />}
          origin={(origin?.baseName || homePlace) ? (
            <MapScreenOrigin
              isMobile={isMobile}
              origin={origin}
              homePlace={homePlace}
              setOrigin={setOrigin}
              mapTitleRef={mapTitleRef}
            />
          ) : null}
          originFact={isMobile && (origin?.baseName || homePlace) ? (
            <MapScreenOriginFact origin={origin} homePlace={homePlace} openFind={openFind} />
          ) : null}
          ask={mapOpen && !isMobile ? askFields : null}
        >
          <MapListContext.Provider value={mapListDoor}>{mapPane}</MapListContext.Provider>
        </MapScreen>

    </>
  );
}

ShellMapLayer.propTypes = {
  overtakenNonce: PropTypes.any,
  overtakenAnswerId: PropTypes.any,
  overtake: PropTypes.any,
  mapOpen: PropTypes.any,
  closeMapAnimated: PropTypes.any,
  stackedOverLayer: PropTypes.any,
  searchSeed: PropTypes.any,
  guideModal: PropTypes.any,
  askSheetShown: PropTypes.any,
  closeMap: PropTypes.any,
  handleMapRoute: PropTypes.any,
  mapTitleRef: PropTypes.any,
  dockEdge: PropTypes.any,
  mapNote: PropTypes.any,
  setMapNote: PropTypes.any,
  isMobile: PropTypes.any,
  openFind: PropTypes.any,
  homePlace: PropTypes.any,
  setOrigin: PropTypes.any,
  askFields: PropTypes.any,
  mapListDoor: PropTypes.any,
  mapPane: PropTypes.any,
};
