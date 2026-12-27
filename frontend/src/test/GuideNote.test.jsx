import React from 'react';
import {
  describe, it, expect, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { GuideProvider, useGuide } from '../context/GuideContext.jsx';
import GuideDock from '../components/guide/GuideDock.jsx';
import GuideLink from '../components/guide/GuideLink.jsx';
import { GUIDE_ORIGIN } from '../utils/guide.js';
import { installViewport, resetViewport } from './askViewport.js';

/**
 * The opening door's note (strip-back-plan.md SB1): This week's `?` passes the forecast's age, the panel draws it
 * under the title in all three presentations, names it with `aria-describedby`, drops it once the guide reports
 * another page, and a later open from any other door never inherits it.
 */

const NOTE = 'Last forecast run 6h ago';

function Harness({ layers = 0 }) {
  return (
    <GuideProvider activeScreen="plan">
      <Doors />
      <GuideDock band="wide" sticky inert={false} />
      {Array.from({ length: layers }, (_, i) => (
        <div key={i} role="dialog" aria-modal="true" aria-label={`Layer ${i}`} />
      ))}
    </GuideProvider>
  );
}

function Doors() {
  const guide = useGuide();
  return (
    <>
      <GuideLink section="fixed" label="What the colours and outlines mean" note={NOTE} />
      <button type="button" data-testid="door-plain" onClick={() => guide.openGuide('map')}>plain</button>
    </>
  );
}

const mount = (props = {}, width = 1280) => {
  installViewport(width);
  return render(<Harness {...props} />);
};
const press = (node) => act(() => { fireEvent.click(node); });
const door = () => screen.getByTestId('guide-link');
const frame = () => screen.getByTestId('guide-frame');
const post = (page) => act(() => {
  window.dispatchEvent(new MessageEvent('message', {
    data: { type: 'photocast-guide', page, title: 'x', hash: '' }, origin: GUIDE_ORIGIN, source: frame().contentWindow,
  }));
});

afterEach(() => {
  cleanup();
  resetViewport();
});

describe('the guide note', () => {
  it('shows the note under the title of the docked column and names it with aria-describedby', () => {
    mount();
    press(door());
    const note = screen.getByTestId('guide-note');
    expect(note).toHaveTextContent(NOTE);
    expect(note.tagName).toBe('P');
    expect(screen.getByTestId('guide-dock')).toHaveAttribute('aria-describedby', note.id);
  });

  it('shows it in the stacked dialog too', () => {
    mount({ layers: 1 });
    press(door());
    const note = screen.getByTestId('guide-note');
    expect(screen.getByTestId('guide-dialog')).toHaveAttribute('aria-describedby', note.id);
  });

  it('shows it in the phone sheet, which names it as its description', () => {
    mount({}, 390);
    press(door());
    const note = screen.getByTestId('guide-note');
    expect(note).toHaveTextContent(NOTE);
    expect(screen.getByTestId('bottom-sheet')).toHaveAttribute('aria-describedby', note.id);
  });

  it('is cleared by a later open from a door that passes none', () => {
    mount();
    press(door());
    expect(screen.getByTestId('guide-note')).toBeInTheDocument();
    press(screen.getByTestId('door-plain'));
    expect(screen.queryByTestId('guide-note')).toBeNull();
    expect(screen.getByTestId('guide-dock')).not.toHaveAttribute('aria-describedby');
  });

  it('stays while the frame reports the page that was opened, and hides once it reports another', () => {
    mount();
    press(door());
    post('reading-the-forecast.html');
    expect(screen.getByTestId('guide-note')).toBeInTheDocument();
    post('map.html');
    expect(screen.queryByTestId('guide-note')).toBeNull();
    expect(screen.getByTestId('guide-dock')).not.toHaveAttribute('aria-describedby');
  });

  it('draws no note and no description when the door passes none', () => {
    mount();
    press(screen.getByTestId('door-plain'));
    expect(screen.queryByTestId('guide-note')).toBeNull();
    expect(screen.getByTestId('guide-dock')).not.toHaveAttribute('aria-describedby');
  });
});
