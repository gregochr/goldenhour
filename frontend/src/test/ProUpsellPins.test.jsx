import { useState } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import ProUpsellDoor, {
  possessive, subregionsAllBody, subregionsCoastBody, subregionsDarkskyBody, subregionsRegionBody,
} from '../components/shared/ProUpsell.jsx';
import { mockOpenGuide } from './guideContextMock.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

/**
 * What the Pro door's focus, listeners and hand-off must still do once they are cut into hooks
 * (frontend-debt-plan.md R1), and the body words' missing cases.
 */

function Door(props) {
  return <ProUpsellDoor label="Scores" heading="Heading" body="Body" testIdPrefix="d" {...props} />;
}

const trigger = () => screen.getByTestId('d-trigger');
const open = () => fireEvent.click(trigger());
const dialog = () => screen.queryByRole('dialog');

/** A door inside a focusable host that can take it away, with somewhere else to put focus. */
function Host({ doorProps = {} }) {
  const [shown, setShown] = useState(true);
  return (
    <div tabIndex={-1} data-testid="host">
      <button type="button" data-testid="hide" onClick={() => setShown(false)}>hide</button>
      {shown && <Door {...doorProps} />}
    </div>
  );
}
Host.propTypes = { doorProps: PropTypes.shape({ unmountFocusRef: PropTypes.shape({ current: PropTypes.object }) }) };

const hide = () => act(() => { fireEvent.click(screen.getByTestId('hide')); });

afterEach(() => {
  vi.restoreAllMocks();
  delete Element.prototype.scrollIntoView;
});

describe('ProUpsellDoor — on opening', () => {
  it('focuses the heading without scrolling to it, then brings the popover into view', () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(<Door />);
    open();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(focus.mock.contexts).toContain(screen.getByTestId('d-heading'));
    expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' });
    expect(scrolled.mock.contexts).toEqual([dialog()]);
  });

  it('keeps the open popover, and focus in it, when its words change', () => {
    const { rerender } = render(<Door />);
    open();
    const shown = dialog();
    const heading = screen.getByTestId('d-heading');
    rerender(<Door heading="Other heading" body="Other body" note="A note" />);
    expect(dialog()).toBe(shown);
    expect(screen.getByTestId('d-heading')).toBe(heading);
    expect(heading).toHaveFocus();
    expect(shown).toHaveAccessibleDescription('Other body A note');
  });

  it('tells the guide to come back to the trigger, which outlives the popover', () => {
    render(<Door guide={{ section: 'lens' }} />);
    open();
    fireEvent.click(screen.getByTestId('d-guide'));
    expect(mockOpenGuide).toHaveBeenCalledTimes(1);
    expect(mockOpenGuide.mock.calls[0][2].returnFocus()).toBe(trigger());
  });

  it('closes for an outside press even when the thing pressed stops the event', () => {
    render(<div><Door /><button type="button" data-testid="greedy">greedy</button></div>);
    screen.getByTestId('greedy').addEventListener('pointerdown', (event) => event.stopPropagation());
    open();
    fireEvent.pointerDown(screen.getByTestId('greedy'));
    expect(dialog()).toBeNull();
  });

  it('takes both document listeners off again when it closes', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    render(<Door />);
    open();
    open();
    const mine = added.mock.calls.filter(([type]) => type === 'pointerdown' || type === 'focusin');
    expect(mine.map(([type]) => type)).toEqual(['pointerdown', 'focusin']);
    expect(removed).toHaveBeenCalledWith('pointerdown', mine[0][1], true);
    expect(removed).toHaveBeenCalledWith('focusin', mine[1][1]);
  });
});

describe('ProUpsellDoor — when the door goes away', () => {
  it('leaves focus alone when focus is not inside it, without even a visit to the host', () => {
    render(<Host />);
    act(() => { screen.getByTestId('hide').focus(); });
    const visited = vi.fn();
    screen.getByTestId('host').addEventListener('focus', visited);
    hide();
    expect(visited).not.toHaveBeenCalled();
    expect(screen.getByTestId('hide')).toHaveFocus();
  });

  it('obeys the hand-off props as they are when it goes, not as they were when it arrived', () => {
    const { rerender } = render(<Host />);
    const named = { current: screen.getByTestId('hide') };
    rerender(<Host doorProps={{ unmountFocusRef: named }} />);
    act(() => { trigger().focus(); });
    hide();
    expect(screen.getByTestId('hide')).toHaveFocus();
  });
});

describe('the sub-region words', () => {
  it('leaves out the sub-region count and the reader\'s own places when there are none', () => {
    expect(subregionsAllBody({
      total: 9, subRegionCount: 0, allowed: 0, picked: 0,
    })).toBe('Pro rates all 9 places.');
  });

  it('says sub-region and sub-regions for one pick and two', () => {
    const facts = { total: 9, subRegionCount: 3, allowed: 4 };
    expect(subregionsAllBody({ ...facts, picked: 1 }))
      .toBe('Pro rates all 9 places across the 3 sub-regions. You see ratings for 4 places in your one sub-region.');
    expect(subregionsAllBody({ ...facts, picked: 2 }))
      .toBe('Pro rates all 9 places across the 3 sub-regions. You see ratings for 4 places in your two sub-regions.');
  });

  it.each([
    [subregionsCoastBody, 'Pro rates the coastal spot on every morning and evening of the run.'],
    [subregionsDarkskyBody, 'Pro rates the dark-sky spot on every night of the run.'],
  ])('%o says "the" spot for one', (body, expected) => {
    expect(body(1)).toBe(expected);
    expect(body(2)).toContain('all 2');
  });

  it('gives a name ending in s a bare apostrophe', () => {
    expect(possessive('the Dales')).toBe('the Dales\'');
    expect(possessive('Cumbria')).toBe('Cumbria\'s');
  });

  it.each([
    [[], 'Pro rates all 3 places in Cumbria, for every sunrise and sunset.'],
    [['Keswick', ''], 'Pro rates all 3 places in Cumbria, Keswick among them, for every sunrise and sunset.'],
    [['A', 'B', 'C'], 'Pro rates all 3 places in Cumbria, A and B among them, for every sunrise and sunset.'],
    [undefined, 'Pro rates all 3 places in Cumbria, for every sunrise and sunset.'],
  ])('names at most two examples (%j)', (examples, expected) => {
    expect(subregionsRegionBody({
      regionName: 'Cumbria', places: 3, subRegionCount: 0, examples,
    })).toBe(expected);
  });
});
