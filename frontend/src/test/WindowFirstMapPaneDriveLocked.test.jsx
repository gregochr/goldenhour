/**
 * The drive lock's route from the role to the Map (docs/engineering/pro-features-gate-plan.md §9 D1): the
 * briefing provider derives `driveLocked = !isPro` from the role, `WindowFirstMapPane` hands it to
 * `MapView`, and a bare render (no provider) is unlocked. `MapView` is stubbed — every assertion is
 * about what it is HANDED, the same level `WindowFirstMapPane.test.jsx` works at.
 */
import {
  MapStub, account, DATES, renderPaneUnderProvider, arrangeLockSuite,
} from './mapPaneLockedMocks.jsx';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render, screen } from '@testing-library/react';
import WindowFirstMapPane from '../components/WindowFirstMapPane.jsx';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';

/** Reads the context value directly, so the derivation is asserted apart from the pane. */
function Probe() {
  const { isPro, driveLocked } = useWindowFirstBriefing();
  return <span data-testid="probe" data-is-pro={String(isPro)} data-drive-locked={String(driveLocked)} />;
}

beforeEach(arrangeLockSuite);
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the drive lock reaches MapView through WindowFirstMapPane', () => {
  it('LITE: the provider derives driveLocked true and the map is handed driveLocked', async () => {
    account.role = 'LITE_USER';
    await act(async () => { renderPaneUnderProvider(Probe); });
    expect(screen.getByTestId('probe')).toHaveAttribute('data-is-pro', 'false');
    expect(screen.getByTestId('probe')).toHaveAttribute('data-drive-locked', 'true');
    expect(MapStub.lastProps.driveLocked).toBe(true);
  });

  it.each(['PRO_USER', 'ADMIN'])('%s: driveLocked is false and the map is handed false', async (role) => {
    account.role = role;
    await act(async () => { renderPaneUnderProvider(Probe); });
    expect(screen.getByTestId('probe')).toHaveAttribute('data-is-pro', 'true');
    expect(screen.getByTestId('probe')).toHaveAttribute('data-drive-locked', 'false');
    expect(MapStub.lastProps.driveLocked).toBe(false);
  });

  it('a bare render with no provider (the context default) is unlocked', () => {
    account.role = 'LITE_USER';
    render(<WindowFirstMapPane locations={[]} dates={DATES} selectedDate={DATES[0]} onSelectDate={vi.fn()} />);
    expect(MapStub.lastProps.driveLocked).toBe(false);
  });
});
