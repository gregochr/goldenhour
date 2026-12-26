/**
 * The two levels together, through the real `MapDrilldown` and the state `MapView` keeps for it: into a region and
 * back to the row it came from, to the panel itself when that region has gone, and Escape at each level.
 */
import React, { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MapDrilldown from '../components/map/MapDrilldown.jsx';
import { EVENT, regionRow } from './mapPanelPinKit.jsx';

const LAKES = regionRow('The Lakes');
const NORTH = regionRow('North East');
const POINTS = [{ id: 1, rid: 'North East', name: 'Bamburgh', r: [5] }];
const onClose = vi.fn();

function Walk({ rows }) {
  const [name, setName] = useState(null);
  const [returnTo, setReturnTo] = useState(null);
  const winPillRef = useRef(null);
  return (
    <MapDrilldown
      activeMapEvent={EVENT}
      windowPanelOpen
      bestBet={{ shown: false, onClose: vi.fn() }}
      region={{
        row: rows.find((r) => r.name === name) ?? null,
        points: POINTS,
        driveMap: new Map(),
        winPillRef,
        onSetRegion: setName,
        onSetReturnTo: setReturnTo,
        onClose,
        onJumpToRegion: vi.fn(),
        onSelectLocation: vi.fn(),
      }}
      window={{
        rows,
        verdicts: new Map(),
        scopeIsArea: true,
        focusRegion: returnTo,
        onClose,
        onSetRegion: setName,
      }}
    />
  );
}
Walk.propTypes = { rows: PropTypes.array.isRequired };

const rowNamed = (name) => screen.getAllByTestId('wf-win-panel-row').find((r) => r.dataset.region === name);
const enter = (name) => fireEvent.click(rowNamed(name));

describe('MapDrilldown: walking between the two levels', () => {
  it('goes into a region, which takes focus, and Escape returns to its row', () => {
    render(<Walk rows={[LAKES, NORTH]} />);
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-panel'));
    enter('North East');
    expect(document.activeElement).toBe(screen.getByTestId('wf-reg-panel'));
    expect(screen.getByTestId('wf-reg-panel-row')).toHaveAttribute('data-location', 'Bamburgh');
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(document.activeElement).toBe(rowNamed('North East'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('returns by the back arrow to the same row, then closes on Escape', () => {
    render(<Walk rows={[LAKES, NORTH]} />);
    enter('The Lakes');
    fireEvent.click(screen.getByTestId('wf-reg-panel-back'));
    expect(document.activeElement).toBe(rowNamed('The Lakes'));
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lands on the panel when the region has left the list while it was open', () => {
    const view = render(<Walk rows={[LAKES, NORTH]} />);
    // Step in and back first, so there is a row to return to when the region goes.
    enter('North East');
    fireEvent.click(screen.getByTestId('wf-reg-panel-back'));
    enter('North East');
    view.rerender(<Walk rows={[LAKES]} />);
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-panel'));
  });
});
