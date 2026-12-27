import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import AppMain from '../components/app/AppMain.jsx';

const g = vi.hoisted(() => ({ shell: null }));
vi.mock('../components/WindowFirstShell.jsx', () => ({ default: (props) => { g.shell = props; return null; } }));
vi.mock('../context/AskContext.jsx', () => ({ AskProvider: ({ children }) => children }));
vi.mock('../components/app/appPanes.jsx', () => ({ buildMapPane: () => null, buildOperationsPane: () => null }));

const noop = () => {};

describe('AppMain', () => {
  it('hands the shell whether the reader\'s settings are still outstanding', () => {
    render(
      <AppMain
        bridge={{ setActiveScreen: noop, registerCloseDialogs: noop, registerOpenMap: noop }}
        settings={{ settingsOpen: false, openSettings: noop, openPostcodeSettings: noop, openHomeSettings: noop }}
        reader={{ placesHintDue: false, settingsPending: true }}
        forecasts={{ loading: false, error: null }}
        dateDomain={{ visibleLocations: [], allDates: [], hasForecastData: true, mapOffered: true }}
        handoffs={{ setMapFindOpen: noop, openMapTabFromPlan: noop, openFindOnMap: noop }}
        bannerDoors={{ operations: { isOpen: false, open: noop, close: noop } }}
        lifted={{
          briefingScores: new Map(), seasonalFeatures: [], handleEvaluationScoresChange: noop,
          handleSeasonalFeaturesChange: noop,
        }}
        session={{ isAdmin: false, isDown: false, logout: noop, rewind: null }}
      />,
    );

    expect(g.shell.settingsPending).toBe(true);
  });
});
