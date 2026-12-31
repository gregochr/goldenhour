/** The served season list: newest answer wins, and a bad or failed read keeps what was shown. */
import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { SeasonsProvider, useSeasons } from '../context/SeasonsContext.jsx';
import { fetchSeasons } from '../api/seasons.js';
import { deferred } from './locationHookKit.js';

vi.mock('../api/seasons.js', () => ({ fetchSeasons: vi.fn() }));

/** The newest `reload` the probe was given. */
const handle = { reload: null };
function Probe({ onReload }) {
  const state = useSeasons();
  useEffect(() => { onReload(state.reload); });
  return <p data-testid="codes">{state.seasons.map((s) => s.code).join(',')}</p>;
}
Probe.propTypes = { onReload: PropTypes.func.isRequired };
const keep = (next) => { handle.reload = next; };
const reload = () => handle.reload();
const mount = async () => {
  await act(async () => { render(<SeasonsProvider><Probe onReload={keep} /></SeasonsProvider>); });
};
const codes = () => screen.getByTestId('codes').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  fetchSeasons.mockResolvedValue([{ code: 'ONE' }]);
});

describe('SeasonsProvider', () => {
  it('keeps the list on a failed re-read and on an answer that is no list', async () => {
    await mount();
    fetchSeasons.mockRejectedValueOnce(new Error('down'));
    await act(async () => { await reload(); });
    expect(codes()).toBe('ONE');
    fetchSeasons.mockResolvedValueOnce('<html>');
    await act(async () => { await reload(); });

    expect(codes()).toBe('ONE');
  });

  it('ignores an earlier read answered after a later one', async () => {
    await mount();
    const slow = deferred();
    fetchSeasons.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([{ code: 'NEW' }]);
    await act(async () => {
      void reload();
      await reload();
    });
    await act(async () => { slow.resolve([{ code: 'OLD' }]); });

    expect(codes()).toBe('NEW');
  });

  it('has no seasons, and a harmless reload, without a provider', async () => {
    render(<Probe onReload={keep} />);

    expect(codes()).toBe('');
    expect(() => reload()).not.toThrow();
  });
});
