import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  describe, it, expect,
} from 'vitest';
import {
  act, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import { useSheetFocusAcrossWidening } from '../hooks/useSheetFocusAcrossWidening.js';

/** A stand-in for the phone sheet: the four peek buttons, a section body and the Ask part. */
function Sheet({ section, paneRef }) {
  useSheetFocusAcrossWidening(section, paneRef);
  return (
    <section data-testid="wf-map-peek">
      {['win', 'tide', 'ask', 'lay'].map((name) => (
        <button key={name} type="button" data-testid={`wf-map-peek-btn-${name}`}>{name}</button>
      ))}
      <button type="button">body control</button>
      <div className="wf-map-peek-ask"><input aria-label="phone ask" /></div>
    </section>
  );
}

/** The wider window's controls; `taker` takes focus itself as it mounts, as another effect might. */
function Wide({ targets, taker }) {
  const takerRef = useRef(null);
  useLayoutEffect(() => { takerRef.current?.focus(); }, []);
  return (
    <>
      {targets.map((id) => <button key={id} type="button" data-testid={id}>{id}</button>)}
      {taker && <button ref={takerRef} type="button">taker</button>}
    </>
  );
}

const ALL = ['map-tide-button', 'wf-win-pill', 'wf-filters-chip', 'ask-field'];

function Screen({ section = null, targets = ALL, taker = false }) {
  const paneRef = useRef(null);
  const [wide, setWide] = useState(false);
  return (
    <div ref={paneRef} data-testid="pane" tabIndex={-1}>
      <button type="button">outside</button>
      {/* A press by `fireEvent` moves no focus, so the sheet goes with focus wherever the test put it. */}
      <button type="button" data-testid="widen" onClick={() => setWide(true)}>widen</button>
      {wide ? <Wide targets={targets} taker={taker} /> : <Sheet section={section} paneRef={paneRef} />}
    </div>
  );
}

const widen = () => act(async () => { fireEvent.click(screen.getByTestId('widen')); });
const peek = (name) => () => screen.getByTestId(`wf-map-peek-btn-${name}`);
const body = () => screen.getByText('body control');
const askInput = () => screen.getByLabelText('phone ask');

describe('useSheetFocusAcrossWidening', () => {
  it.each([
    ['the Windows button', null, peek('win'), 'wf-win-pill'],
    ['the Tide button', null, peek('tide'), 'map-tide-button'],
    ['the Layers button', null, peek('lay'), 'wf-filters-chip'],
    ['the Ask button', null, peek('ask'), 'ask-field'],
    ['the Windows section', 'win', body, 'wf-win-pill'],
    ['the Tide section', 'tide', body, 'map-tide-button'],
    ['the Layers section', 'lay', body, 'wf-filters-chip'],
    ['the Ask section', 'ask', askInput, 'ask-field'],
    ['a minimised answer, no section open', null, askInput, 'ask-field'],
    ['another button while a section is open', 'win', peek('lay'), 'wf-win-pill'],
  ])('with focus on %s, hands it to the wider window\'s control', async (_, section, from, to) => {
    render(<Screen section={section} />);
    from().focus();

    await widen();

    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId(to)));
  });

  it('falls back to the map pane when the wider window does not draw that control', async () => {
    render(<Screen targets={[]} />);
    peek('lay')().focus();

    await widen();

    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('pane')));
  });

  it('takes nothing when focus was outside the sheet', async () => {
    render(<Screen section="win" />);
    screen.getByText('outside').focus();

    await widen();

    expect(document.activeElement).toBe(screen.getByText('outside'));
  });

  it('takes nothing when something else has taken focus by the time the window is drawn', async () => {
    render(<Screen taker />);
    peek('win')().focus();

    await widen();

    expect(document.activeElement).toBe(screen.getByText('taker'));
  });
});
