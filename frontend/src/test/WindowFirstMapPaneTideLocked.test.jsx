/**
 * The lock's route from the role to the Map (docs/engineering/tide-pro-gate-plan.md §3, §5.4): the
 * briefing provider derives `tideLocked = !isPro` from the role, `WindowFirstMapPane` hands it to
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
  const { isPro, tideLocked } = useWindowFirstBriefing();
  return <span data-testid="probe" data-is-pro={String(isPro)} data-tide-locked={String(tideLocked)} />;
}

beforeEach(arrangeLockSuite);
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the tide lock reaches MapView through WindowFirstMapPane', () => {
  it('LITE: the provider derives tideLocked true and the map is handed tideLocked', async () => {
    account.role = 'LITE_USER';
    await act(async () => { renderPaneUnderProvider(Probe); });
    expect(screen.getByTestId('probe')).toHaveAttribute('data-is-pro', 'false');
    expect(screen.getByTestId('probe')).toHaveAttribute('data-tide-locked', 'true');
    expect(MapStub.lastProps.tideLocked).toBe(true);
  });

  it.each(['PRO_USER', 'ADMIN'])('%s: tideLocked is false and the map is handed false', async (role) => {
    account.role = role;
    await act(async () => { renderPaneUnderProvider(Probe); });
    expect(screen.getByTestId('probe')).toHaveAttribute('data-is-pro', 'true');
    expect(screen.getByTestId('probe')).toHaveAttribute('data-tide-locked', 'false');
    expect(MapStub.lastProps.tideLocked).toBe(false);
  });

  it('a bare render with no provider (the context default) is unlocked', () => {
    account.role = 'LITE_USER';
    render(<WindowFirstMapPane locations={[]} dates={DATES} selectedDate={DATES[0]} onSelectDate={vi.fn()} />);
    expect(MapStub.lastProps.tideLocked).toBe(false);
  });
});
