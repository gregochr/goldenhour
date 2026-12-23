import React from 'react';
import PropTypes from 'prop-types';
import MapScreen from '../MapScreen.jsx';
import MapScreenFind from './MapScreenFind.jsx';
import MapScreenOrigin from './MapScreenOrigin.jsx';
import MapScreenOriginFact from './MapScreenOriginFact.jsx';
import { MapListContext } from '../../context/MapListContext.jsx';

/** The map view. */
export default function ShellMapLayer({ screen, sheets, askModel, rest, p }) {
  const { overtakenNonce, overtakenAnswerId, overtake, view, layers, guideModal, isMobile, data } = screen;
  const { doors } = sheets;
  const { stackedOverLayer, entry, mapListDoor } = askModel;
  const { map, askUi } = rest;
  const { mapOpen, mapTitleRef, mapNote, setMapNote } = view;
  const { closeMapAnimated, closeMap } = doors;
  const { searchSeed } = layers;
  const { askSheetShown, handleMapRoute, dockEdge } = entry;
  const { openFind } = map;
  const { homePlace, setOrigin, origin } = data;
  const { askFields } = askUi;
  const { mapPane } = p;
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
  screen: PropTypes.any,
  sheets: PropTypes.any,
  askModel: PropTypes.any,
  rest: PropTypes.any,
  p: PropTypes.any,
};
