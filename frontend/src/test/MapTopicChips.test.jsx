import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MapTopicChips, { MapTopicSkyLines } from '../components/map/MapTopicChips.jsx';
import { labelInNameResult } from './labelInNameCheck.js';

const TIDE = {
  type: 'KING_TIDE', name: 'King tide', glyph: '🌊', colour: '#6CC3E0',
  where: '66 coastal', label: 'King tide, 66 coastal places', wholeSky: false, bigSeas: false,
};
const AURORA = {
  type: 'AURORA', name: 'Aurora', glyph: '🌌', colour: '#8E86D6',
  where: 'sky-wide', label: 'Aurora, sky-wide', wholeSky: true, bigSeas: false,
};
const SEAS = {
  type: 'BIG_SEAS', name: 'Big seas', glyph: null, colour: '#92D6EC',
  where: '4 structures', label: 'Big seas, 4 structures', wholeSky: false, bigSeas: true,
};

function renderChips(props = {}) {
  const onToggle = vi.fn();
  const utils = render(
    <MapTopicChips chips={[SEAS, TIDE, AURORA]} selectedTypes={[]} onToggle={onToggle} {...props} />,
  );
  return { onToggle, ...utils };
}

describe('MapTopicChips: the toggle', () => {
  it('renders one toggle button per chip in a labelled group, with the state in aria-pressed, several on at once', () => {
    renderChips({ selectedTypes: ['KING_TIDE', 'AURORA'] });
    const group = screen.getByRole('group', { name: 'Hot topics on this window' });
    expect(group).toBe(screen.getByTestId('wf-topics'));
    expect(screen.getByRole('button', { name: 'King tide, 66 coastal places' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Aurora, sky-wide' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Big seas, 4 structures' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps the accessible name the same whether pressed or not (aria-pressed carries the state)', () => {
    const { rerender, onToggle } = renderChips({ selectedTypes: [] });
    const before = screen.getByTestId('wf-topic-chip-KING_TIDE').getAttribute('aria-label');
    rerender(<MapTopicChips chips={[SEAS, TIDE, AURORA]} selectedTypes={['KING_TIDE']} onToggle={onToggle} />);
    expect(screen.getByTestId('wf-topic-chip-KING_TIDE').getAttribute('aria-label')).toBe(before);
  });

  it('calls onToggle with the chip\'s type on press', () => {
    const { onToggle } = renderChips();
    fireEvent.click(screen.getByTestId('wf-topic-chip-AURORA'));
    expect(onToggle).toHaveBeenCalledWith('AURORA');
  });

  it('draws each chip\'s own line icon, decorative, and Big seas\' breaking wave', () => {
    renderChips();
    expect(screen.getByTestId('wf-topic-chip-BIG_SEAS').querySelector('[data-icon="BIG_SEAS"]')).not.toBeNull();
    expect(screen.getByTestId('wf-topic-chip-KING_TIDE').querySelector('[data-icon="KING_TIDE"]')).not.toBeNull();
    expect(screen.getByTestId('wf-topic-chip-AURORA').querySelector('svg').getAttribute('aria-hidden')).toBe('true');
  });

  it('carries no topic colour and no count: the topic is told apart by its icon', () => {
    renderChips();
    const chip = screen.getByTestId('wf-topic-chip-KING_TIDE');
    expect(chip.style.getPropertyValue('--wf-tc')).toBe('');
    expect(chip.textContent).not.toContain('66');
    expect(chip.textContent).not.toContain('coastal');
  });

  it('gives the chip its accessible name as its title too', () => {
    renderChips();
    expect(screen.getByTestId('wf-topic-chip-KING_TIDE')).toHaveAttribute('title', 'King tide, 66 coastal places');
  });
});

describe('MapTopicChips: the two layouts', () => {
  it('row: the icon and the name, in a group that is the toolbar\'s own flex item', () => {
    renderChips();
    const group = screen.getByTestId('wf-topics');
    expect(group).toHaveClass('wf-topics--row');
    expect(group).toHaveAttribute('data-layout', 'row');
    expect(screen.getByTestId('wf-topic-chip-KING_TIDE')).toHaveTextContent('King tide');
    expect(screen.queryByTestId('wf-topics-column')).toBeNull();
  });

  it('column: the icon alone (no words), a column group with its own test id', () => {
    renderChips({ layout: 'column' });
    const group = screen.getByTestId('wf-topics-column');
    expect(group).toHaveClass('wf-topics--column');
    expect(group).toHaveAttribute('data-layout', 'column');
    expect(screen.queryByTestId('wf-topics')).toBeNull();
    const chip = screen.getByTestId('wf-topic-chip-KING_TIDE');
    expect(chip.textContent).toBe('');
    expect(chip).toHaveAccessibleName('King tide, 66 coastal places');
    expect(chip.querySelector('[data-icon="KING_TIDE"]')).not.toBeNull();
  });

  it('keeps the short high-water-on-the-light mark in the row only, and only for HW', () => {
    const hw = { ...TIDE, light: { align: 'HW', text: 'HW on the light' } };
    const mid = { ...TIDE, type: 'SPRING_TIDE', name: 'Spring tide', label: 'Spring tide, mid tide', light: { align: null, text: 'mid tide' } };
    const { rerender, onToggle } = renderChips({ chips: [hw, mid] });
    expect(screen.getByTestId('wf-topic-chip-KING_TIDE')).toHaveTextContent('HW on the light');
    expect(screen.getByTestId('wf-topic-chip-SPRING_TIDE')).not.toHaveTextContent('mid tide');
    rerender(<MapTopicChips chips={[hw, mid]} selectedTypes={[]} onToggle={onToggle} layout="column" />);
    expect(screen.getByTestId('wf-topic-chip-KING_TIDE')).not.toHaveTextContent('HW');
    expect(screen.queryByTestId('wf-topic-light')).toBeNull();
  });
});

describe('MapTopicChips: a LITE reader\'s locked tide chip', () => {
  const locked = { lockedTopicTypes: ['KING_TIDE'], upsellOpen: false, upsellId: 'upsell-1' };

  it('row: a Pro pill, ", Pro" in the name, a popover door and not a toggle; onToggle gets the element', () => {
    const { onToggle } = renderChips(locked);
    const chip = screen.getByTestId('wf-topic-chip-KING_TIDE');
    expect(chip).toHaveAccessibleName('King tide, 66 coastal places, Pro');
    expect(chip).toHaveAttribute('aria-haspopup', 'dialog');
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    expect(chip).toHaveAttribute('aria-controls', 'upsell-1');
    expect(chip).not.toHaveAttribute('aria-pressed');
    expect(screen.getByTestId('wf-topic-pro-KING_TIDE')).toHaveClass('wf-lens-pro');
    fireEvent.click(chip);
    expect(onToggle).toHaveBeenCalledWith('KING_TIDE', chip);
  });

  it('column: greyed, no pill, ", Pro" in the name', () => {
    renderChips({ ...locked, layout: 'column' });
    const chip = screen.getByTestId('wf-topic-chip-KING_TIDE');
    expect(chip).toHaveAccessibleName('King tide, 66 coastal places, Pro');
    expect(chip).toHaveAttribute('data-locked', 'true');
    expect(screen.queryByTestId('wf-topic-pro-KING_TIDE')).toBeNull();
  });

  it('a phone door with no coastal spot in view is aria-disabled and says so', () => {
    renderChips({
      ...locked, layout: 'column', doorPopup: false, doorDisabled: true,
    });
    const chip = screen.getByTestId('wf-topic-chip-KING_TIDE');
    expect(chip).toHaveAttribute('aria-disabled', 'true');
    expect(chip).not.toHaveAttribute('aria-haspopup');
    expect(chip).toHaveAccessibleName('King tide, 66 coastal places, Pro, no coastal spot in view');
  });
});

describe('MapTopicSkyLines: the whole-sky lines', () => {
  it('prints one line per chip, in order, with the full text; not a live region', () => {
    const meteor = { ...AURORA, type: 'METEOR', name: 'Meteors', label: 'Meteors, sky-wide' };
    render(<MapTopicSkyLines chips={[AURORA, meteor]} />);
    const lines = screen.getAllByTestId('wf-topic-skywide');
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toContain('Aurora possible · sky-wide — every location in range sees it or none does');
    expect(lines[1].textContent).toContain('Meteors · sky-wide — every location in range sees it or none does');
    expect(lines[0]).not.toHaveAttribute('role');
    expect(lines[0]).not.toHaveAttribute('aria-live');
  });

  it('prints the short form for the phone, and nothing at all for no chips', () => {
    const { rerender, container } = render(<MapTopicSkyLines chips={[AURORA]} short />);
    expect(screen.getByTestId('wf-topic-skywide').textContent).toContain('Aurora possible · sky-wide');
    expect(screen.getByTestId('wf-topic-skywide').textContent).not.toContain('every location');
    rerender(<MapTopicSkyLines chips={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('MapTopicChips: focus when the focused chip unmounts', () => {
  it('moves focus to the group', () => {
    const { rerender, onToggle } = renderChips({ selectedTypes: ['KING_TIDE'] });
    const tide = screen.getByTestId('wf-topic-chip-KING_TIDE');
    tide.focus();
    expect(document.activeElement).toBe(tide);
    rerender(<MapTopicChips chips={[SEAS, AURORA]} selectedTypes={[]} onToggle={onToggle} />);
    expect(screen.queryByTestId('wf-topic-chip-KING_TIDE')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('wf-topics'));
  });

  it('parks in the column too', () => {
    const { rerender, onToggle } = renderChips({ layout: 'column' });
    screen.getByTestId('wf-topic-chip-KING_TIDE').focus();
    rerender(<MapTopicChips chips={[SEAS, AURORA]} selectedTypes={[]} onToggle={onToggle} layout="column" />);
    expect(document.activeElement).toBe(screen.getByTestId('wf-topics-column'));
  });

  it('⚠️ still parks when the browser fired a blur BEFORE the removal (Chromium does, element still connected)', () => {
    const { rerender, onToggle } = renderChips();
    const tide = screen.getByTestId('wf-topic-chip-KING_TIDE');
    tide.focus();
    // What Chromium does on removing the focused element: blur first, the node still in the document.
    fireEvent.blur(tide);
    rerender(<MapTopicChips chips={[SEAS, AURORA]} selectedTypes={[]} onToggle={onToggle} />);
    expect(document.activeElement).toBe(screen.getByTestId('wf-topics'));
  });

  it('falls back to fallbackFocus when the chips drop to none and the whole row goes away', () => {
    const fallbackFocus = vi.fn();
    const { rerender, onToggle } = renderChips({ fallbackFocus });
    screen.getByTestId('wf-topic-chip-AURORA').focus();
    rerender(<MapTopicChips chips={[]} selectedTypes={[]} onToggle={onToggle} fallbackFocus={fallbackFocus} />);
    expect(fallbackFocus).toHaveBeenCalledTimes(1);
  });

  it('leaves focus alone when an UNFOCUSED chip unmounts', () => {
    const fallbackFocus = vi.fn();
    const { rerender, onToggle } = renderChips({ fallbackFocus });
    const aurora = screen.getByTestId('wf-topic-chip-AURORA');
    aurora.focus();
    rerender(<MapTopicChips chips={[SEAS, AURORA]} selectedTypes={[]} onToggle={onToggle} fallbackFocus={fallbackFocus} />);
    expect(document.activeElement).toBe(screen.getByTestId('wf-topic-chip-AURORA'));
    expect(fallbackFocus).not.toHaveBeenCalled();
  });

  it('does not steal focus after the reader has moved on to something else', () => {
    const { rerender, onToggle } = renderChips();
    const tide = screen.getByTestId('wf-topic-chip-KING_TIDE');
    tide.focus();
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    rerender(<MapTopicChips chips={[SEAS, AURORA]} selectedTypes={[]} onToggle={onToggle} />);
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
});

describe('MapTopicChips: nothing to say', () => {
  it('renders nothing at all when the window has no chips: no group, no divider, no column', () => {
    const { container, rerender, onToggle } = renderChips({ chips: [] });
    expect(container).toBeEmptyDOMElement();
    rerender(<MapTopicChips chips={[]} selectedTypes={[]} onToggle={onToggle} layout="column" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('MapTopicChips: the visible text satisfies WCAG 2.5.3 (label in name)', () => {
  const SPRING = {
    type: 'SPRING_TIDE', name: 'Spring tide', glyph: '🌊', colour: '#6CC3E0',
    where: '3 coastal', label: 'Spring tide, HW on the light, 3 coastal places', wholeSky: false, bigSeas: false,
    light: { text: 'HW on the light', align: 'HW' },
  };

  it('keeps a space between the icon, name and light, so the words do not glue', () => {
    renderChips({ chips: [SPRING] });
    const chip = screen.getByTestId('wf-topic-chip-SPRING_TIDE');
    expect(chip.textContent).toBe(' Spring tide HW on the light');
    // The accessible name is untouched: the separators are text nodes, not a rename.
    expect(chip).toHaveAccessibleName('Spring tide, HW on the light, 3 coastal places');
  });

  it("passes axe's own label-content-name-mismatch check for every chip shape", async () => {
    renderChips({ chips: [SPRING, TIDE, AURORA, SEAS] });
    const buttons = screen.getAllByRole('button');
    for (const button of buttons) {
      expect(await labelInNameResult(button)).toEqual({ violations: 0, passes: 1, incomplete: 0 });
    }
  });
});
