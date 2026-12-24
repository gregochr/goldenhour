import React from 'react';
import MapScreen from '../MapScreen.jsx';
import MapScreenFind from './MapScreenFind.jsx';
import MapScreenOrigin from './MapScreenOrigin.jsx';
import MapScreenOriginFact from './MapScreenOriginFact.jsx';
import { MapListContext } from '../../context/MapListContext.jsx';

export default function ProtoMapView({ p, brief, layers, screen, sheets, host, doors, find, ask, isMobile }) {
  const { overtakenNonce, overtakenAnswerId, overtake } = host;
  const { mapOpen, mapTitleRef, mapNote, setMapNote } = screen;
  const { closeMapAnimated, closeMap } = doors;
  const { stackedOverLayer } = sheets;
  const { searchSeed } = layers;
  const { guideModal } = host.guide;
  const { askSheetShown, handleMapRoute, dockEdge, askFields, mapListDoor } = ask;
  const { openFind } = find;
  const { origin, homePlace, setOrigin } = brief;
  const { mapPane } = p;
  return (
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
  );
}
