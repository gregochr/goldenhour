import React from 'react';
import PropTypes from 'prop-types';
import MapScreen from '../MapScreen.jsx';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
import MapScreenFind from './MapScreenFind.jsx';
import MapScreenOrigin from './MapScreenOrigin.jsx';
import MapScreenOriginFact from './MapScreenOriginFact.jsx';
import { MapListContext } from '../../context/MapListContext.jsx';

/**
 * The map view as the shell fills it: its header's Find and origin controls, what a press on the scrim does, and the
 * Map pane under the shell's List door (`shell-app-split-plan.md` F7). The shell keeps the mount condition (the pane
 * mounts on the first open) and decides whether the Ask field is drawn in the header.
 */
export default function ShellMapView({
  askOvertaken, askOvertakenAnswer, overtakeAsk, open, onClose, closeMap, scrimHeld, onRoute, titleRef, right, note,
  setNote, isMobile, openFind, origin, homePlace, setOrigin, ask, mapListDoor, mapPane, strip,
}) {
  /** There is somewhere to name: the away origin's base, or the reader's home. */
  const originNamed = Boolean(origin?.baseName || homePlace);
  return (
    <MapScreen
      askOvertaken={askOvertaken}
      askOvertakenAnswer={askOvertakenAnswer}
      overtakeAsk={overtakeAsk}
      open={open}
      onClose={onClose}
      // The scrim closes the view only when nothing is stacked over it: a press that lands there while a sheet or
      // Find stands belongs to that layer's own backdrop.
      onScrimPress={() => {
        if (scrimHeld) return;
        closeMap();
      }}
      onRoute={onRoute}
      titleRef={titleRef}
      right={right}
      note={note}
      onDismissNote={() => setNote(null)}
      phone={isMobile}
      find={<MapScreenFind isMobile={isMobile} openFind={openFind} />}
      origin={originNamed ? (
        <MapScreenOrigin
          isMobile={isMobile}
          origin={origin}
          homePlace={homePlace}
          setOrigin={setOrigin}
          mapTitleRef={titleRef}
        />
      ) : null}
      originFact={isMobile && originNamed ? (
        <MapScreenOriginFact origin={origin} homePlace={homePlace} openFind={openFind} />
      ) : null}
      ask={ask}
      strip={strip}
    >
      {/* The pane is a lazy chunk (`appPanes`): if it does not arrive, the view says so under its own header. */}
      <ChunkErrorBoundary variant="block" label="the map" onlyChunkErrors>
        <MapListContext.Provider value={mapListDoor}>{mapPane}</MapListContext.Provider>
      </ChunkErrorBoundary>
    </MapScreen>
  );
}

ShellMapView.propTypes = {
  askOvertaken: PropTypes.number,
  askOvertakenAnswer: PropTypes.number,
  overtakeAsk: PropTypes.func.isRequired,
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  closeMap: PropTypes.func.isRequired,
  scrimHeld: PropTypes.bool.isRequired,
  onRoute: PropTypes.func.isRequired,
  titleRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  right: PropTypes.number,
  note: PropTypes.string,
  setNote: PropTypes.func.isRequired,
  isMobile: PropTypes.bool.isRequired,
  openFind: PropTypes.func.isRequired,
  origin: PropTypes.shape({ baseName: PropTypes.string }),
  homePlace: PropTypes.string,
  setOrigin: PropTypes.func,
  ask: PropTypes.node,
  mapListDoor: PropTypes.object,
  mapPane: PropTypes.node.isRequired,
  strip: PropTypes.node,
};
