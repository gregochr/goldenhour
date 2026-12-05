import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatThumbLabels from '../components/heatstrip/HeatThumbLabels.jsx';

afterEach(cleanup);

const FRAME = {
  home: { x: 1, y: 2 }, regions: [{ name: 'Lake District' }, { name: 'Yorkshire Dales' }], hot: 'Yorkshire Dales', tiny: false,
};

const renderLabels = (props = {}) => {
  const registerLabelNode = props.registerLabelNode ?? vi.fn();
  render(
    <HeatThumbLabels
      cardKey="2026-10-05:SUNRISE"
      geoFrame={FRAME}
      placement={undefined}
      measured={false}
      registerLabelNode={registerLabelNode}
      {...props}
    />,
  );
  return registerLabelNode;
};

describe('HeatThumbLabels', () => {
  it('is an empty aria-hidden layer with no frame', () => {
    renderLabels({ geoFrame: null });
    const layer = screen.getByTestId('wf-heat-labels');
    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer).toBeEmptyDOMElement();
  });

  it('renders every candidate off-screen and hidden while unmeasured', () => {
    renderLabels();
    const home = screen.getByTestId('wf-heat-home');
    expect(home).toHaveStyle({ left: '-9999px', top: '0px', visibility: 'hidden' });
    expect(home).toHaveTextContent('HOME');
    expect(screen.getAllByTestId('wf-heat-area')).toHaveLength(2);
    screen.getAllByTestId('wf-heat-area').forEach((area) => {
      expect(area).toHaveStyle({ left: '-9999px', visibility: 'hidden' });
    });
  });

  it('draws the full form of a region name on a frame that is not tiny', () => {
    renderLabels();
    const [lakes, dales] = screen.getAllByTestId('wf-heat-area');
    expect(lakes).toHaveTextContent(/^LAKE DISTRICT$/);
    expect(dales).toHaveTextContent(/^YORKSHIRE DALES$/);
  });

  it('names each region and marks only the hot one', () => {
    renderLabels();
    const [lakes, dales] = screen.getAllByTestId('wf-heat-area');
    expect(lakes).toHaveAttribute('data-region', 'Lake District');
    expect(lakes).not.toHaveAttribute('data-hot');
    expect(dales).toHaveAttribute('data-region', 'Yorkshire Dales');
    expect(dales).toHaveAttribute('data-hot', 'true');
  });

  it('draws the tiny form of a region name on a tiny frame', () => {
    renderLabels({ geoFrame: { ...FRAME, tiny: true } });
    const [lakes, dales] = screen.getAllByTestId('wf-heat-area');
    expect(lakes).toHaveTextContent(/^LAKES$/);
    expect(dales).toHaveTextContent(/^DALES$/);
  });

  it('places measured labels at their boxes', () => {
    renderLabels({
      measured: true,
      placement: { home: { x: 30, y: 90 }, regions: new Map([['Lake District', { x: 5, y: 6 }], ['Yorkshire Dales', { x: 7, y: 8 }]]) },
    });
    expect(screen.getByTestId('wf-heat-home')).toHaveStyle({ left: '30px', top: '90px' });
    const [lakes, dales] = screen.getAllByTestId('wf-heat-area');
    expect(lakes).toHaveStyle({ left: '5px', top: '6px' });
    expect(dales).toHaveStyle({ left: '7px', top: '8px' });
    expect(lakes.style.visibility).toBe('');
  });

  it('drops a measured label the placement pass dropped, home and region alike', () => {
    renderLabels({
      measured: true,
      placement: { home: null, regions: new Map([['Yorkshire Dales', { x: 7, y: 8 }]]) },
    });
    expect(screen.queryByTestId('wf-heat-home')).toBeNull();
    expect(screen.getAllByTestId('wf-heat-area')).toHaveLength(1);
    expect(screen.getByTestId('wf-heat-area')).toHaveAttribute('data-region', 'Yorkshire Dales');
  });

  it('draws no home marker when the frame has none, and no regions when it lists none', () => {
    renderLabels({ geoFrame: { home: null, regions: undefined, hot: null, tiny: false } });
    expect(screen.queryByTestId('wf-heat-home')).toBeNull();
    expect(screen.queryByTestId('wf-heat-area')).toBeNull();
  });

  it('registers each node under the card key, so the placement pass can measure it', () => {
    const register = renderLabels();
    const ids = register.mock.calls.map(([id]) => id);
    expect(ids).toEqual([
      '2026-10-05:SUNRISE::home',
      '2026-10-05:SUNRISE::region::Lake District',
      '2026-10-05:SUNRISE::region::Yorkshire Dales',
    ]);
    const home = register.mock.calls.find(([id]) => id.endsWith('::home'));
    expect(home[1]).toBe(screen.getByTestId('wf-heat-home'));
  });

  it('releases a node when its label unmounts', () => {
    const register = vi.fn();
    const { rerender } = render(
      <HeatThumbLabels cardKey="k" geoFrame={FRAME} measured={false} registerLabelNode={register} />,
    );
    register.mockClear();
    rerender(<HeatThumbLabels cardKey="k" geoFrame={null} measured={false} registerLabelNode={register} />);
    expect(register).toHaveBeenCalledWith('k::home', null);
  });
});
