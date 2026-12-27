import React, { useState } from 'react';
import {
  describe, it, expect, vi,
} from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import MastheadToday from '../components/MastheadToday.jsx';
import { MastheadFind, MastheadFindField } from '../components/MastheadFind.jsx';
import { readFileSync } from 'node:fs';
import { SET_POSTCODE_DESKTOP, SET_POSTCODE_SHORT } from '../utils/postcodeNudge.js';

/**
 * Today's light in the masthead (Fell F5c): home, away, away with no light, no postcode and no answer, each on the phone
 * and on the wide arm; the phone popover as a non-modal disclosure; and the nudge's focus handoff.
 */

const HOME = {
  label: 'Home · NE66 1NG', shortLabel: 'NE66 1NG', civilDawn: '07:38', sunrise: '08:22', sunset: '15:39', civilDusk: '16:24',
};
const AWAY = {
  label: 'Keswick', shortLabel: 'Keswick', civilDawn: '07:43', sunrise: '08:27', sunset: '15:41', civilDusk: '16:26',
};
const LAKES = { id: 3, name: 'The Lake District', baseName: 'Keswick' };

/** Holds the popover's open state, which in the app is the shell's. */
function Host({ phone = false, onSetPostcode = vi.fn(), onOpenSearch = vi.fn(), initialOpen = false, ...props }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <>
      <button type="button" data-testid="menu">menu</button>
      <MastheadToday
        phone={phone}
        origin={null}
        homePlace="Durham"
        popoverOpen={open}
        onPopoverOpenChange={setOpen}
        onSetPostcode={onSetPostcode}
        onOpenSearch={onOpenSearch}
        fallbackFocus={() => screen.getByTestId('menu')}
        {...props}
      />
      <button type="button" data-testid="outside">outside</button>
    </>
  );
}

describe('MastheadToday — the wide arm', () => {
  it('home: Today, then Sunrise and Sunset with their blue-hour edges, all served, and no control', () => {
    render(<Host light={HOME} />);
    expect(screen.getByTestId('masthead-today')).toHaveAttribute('aria-label', 'Today at Home');
    expect(screen.getByTestId('masthead-today-label')).toHaveTextContent(/^Today$/);
    expect(screen.getByTestId('masthead-sunrise')).toHaveTextContent('Sunrise08:22');
    expect(screen.getByTestId('masthead-sunset')).toHaveTextContent('Sunset15:39');
    expect(screen.getByTestId('masthead-today').querySelector('button')).toBeNull();
  });

  it('away: "Today at Keswick" with the AWAY light, never home\'s times', () => {
    render(<Host light={HOME} awayLight={AWAY} origin={LAKES} />);
    expect(screen.getByTestId('masthead-today-label')).toHaveTextContent('Today at Keswick');
    expect(screen.getByTestId('masthead-sunrise')).toHaveTextContent('08:27');
    expect(screen.queryByText('08:22')).toBeNull();
    expect(screen.getByTestId('masthead-today').querySelector('button')).toBeNull();
  });

  it.each([['404 (null)', null], ['unresolved (undefined)', undefined]])(
    'away with an away light that is %s: the label alone, never home\'s times', (_name, awayLight) => {
      render(<Host light={HOME} awayLight={awayLight} origin={LAKES} />);
      expect(screen.getByTestId('masthead-today-label')).toHaveTextContent('Today at Keswick');
      expect(screen.queryByTestId('masthead-sunrise')).toBeNull();
      expect(screen.queryByText('08:22')).toBeNull();
    },
  );

  it('no postcode: the calmed nudge, still a button into settings, handed the focus resolver', () => {
    const onSetPostcode = vi.fn();
    render(<Host light={null} homePlace={null} onSetPostcode={onSetPostcode} />);
    const nudge = screen.getByRole('button', { name: SET_POSTCODE_DESKTOP });
    expect(nudge).toHaveAttribute('data-unset', 'true');
    fireEvent.click(nudge);
    expect(onSetPostcode).toHaveBeenCalledTimes(1);
    expect(onSetPostcode.mock.calls[0][0]()).toBe(nudge);
  });

  it('a saved home OUTRANKS a 204 from the light, and a failed fetch is no claim about the account', () => {
    const { rerender } = render(<Host light={null} homePlace="Durham" />);
    expect(screen.queryByTestId('masthead-set-postcode')).toBeNull();
    rerender(<Host light={undefined} homePlace={undefined} />);
    expect(screen.queryByTestId('masthead-set-postcode')).toBeNull();
  });

  it('undefined (no answer, or a failed fetch) draws nothing at home', () => {
    const { container } = render(<Host light={undefined} homePlace="Durham" />);
    expect(container.querySelector('[data-testid="masthead-today"]')).toBeNull();
  });

  it('withholds the nudge while away, whatever the light says', () => {
    render(<Host light={null} awayLight={AWAY} origin={LAKES} homePlace={null} />);
    expect(screen.queryByTestId('masthead-set-postcode')).toBeNull();
  });
});

describe('MastheadToday — the phone', () => {
  it('home: sunrise over sunset in one disclosure button named for the day', () => {
    render(<Host phone light={HOME} />);
    const button = screen.getByRole('button', { name: /^08:22 15:39/ });
    // WCAG 2.5.3: the name starts with the visible words; the context follows them.
    expect(button).toHaveAccessibleName('08:22 15:39, sunrise then sunset, today at Home. Show blue hour times');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveAttribute('aria-controls');
    expect(button).toHaveTextContent('08:22 15:39');
    expect(screen.queryByTestId('masthead-today-away')).toBeNull();
  });

  it('away: "At Keswick" above the AWAY times', () => {
    render(<Host phone light={HOME} awayLight={AWAY} origin={LAKES} />);
    expect(screen.getByTestId('masthead-today-away')).toHaveTextContent('At Keswick');
    expect(screen.getByTestId('masthead-light-button')).toHaveTextContent('08:27 15:41');
    expect(screen.queryByText('08:22')).toBeNull();
  });

  it.each([null, undefined])('away with an away light of %s: the label alone, not a button', (awayLight) => {
    render(<Host phone light={HOME} awayLight={awayLight} origin={LAKES} />);
    expect(screen.getByTestId('masthead-today-phone-name')).toHaveTextContent('At Keswick');
    expect(screen.queryByTestId('masthead-light-button')).toBeNull();
    expect(screen.queryByText('08:22')).toBeNull();
  });

  it('no postcode: "Set a postcode" in the row, a button into settings', () => {
    const onSetPostcode = vi.fn();
    render(<Host phone light={null} homePlace={null} onSetPostcode={onSetPostcode} />);
    fireEvent.click(screen.getByRole('button', { name: SET_POSTCODE_SHORT }));
    expect(onSetPostcode).toHaveBeenCalledTimes(1);
  });

  it('undefined draws nothing', () => {
    const { container } = render(<Host phone light={undefined} homePlace="Durham" />);
    expect(container.querySelector('[data-testid="masthead-light-button"]')).toBeNull();
    expect(container.querySelector('[data-testid="masthead-set-postcode"]')).toBeNull();
  });

  it('opens a popover with all four times and the way to another place', () => {
    render(<Host phone light={HOME} />);
    fireEvent.click(screen.getByTestId('masthead-light-button'));
    const pop = screen.getByTestId('masthead-light-popover');
    expect(pop).toHaveTextContent('Today at Home');
    ['07:38', '08:22', '15:39', '16:24'].forEach((time) => expect(pop).toHaveTextContent(time));
    expect(screen.getByTestId('masthead-light-button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('leaves out the blue-hour rows of a kept answer that has no civil times', () => {
    render(<Host phone light={{ ...HOME, civilDawn: null, civilDusk: null }} initialOpen />);
    const pop = screen.getByTestId('masthead-light-popover');
    expect(pop).toHaveTextContent('08:22');
    expect(pop).not.toHaveTextContent('Blue hour');
  });

  it('Escape closes it and returns focus to the button', () => {
    render(<Host phone light={HOME} initialOpen />);
    const button = screen.getByTestId('masthead-light-button');
    act(() => screen.getByTestId('masthead-light-another').focus());
    fireEvent.keyDown(screen.getByTestId('masthead-light-another'), { key: 'Escape' });
    expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('an outside press (the catcher) closes it and returns focus to the button', () => {
    render(<Host phone light={HOME} initialOpen />);
    fireEvent.click(screen.getByTestId('masthead-light-catcher'));
    expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('masthead-light-button'));
  });

  it('Tab leaving it closes it', () => {
    render(<Host phone light={HOME} initialOpen />);
    act(() => screen.getByTestId('masthead-light-button').focus());
    fireEvent.blur(screen.getByTestId('masthead-light-button'), { relatedTarget: screen.getByTestId('outside') });
    expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
  });

  it('"Times for another place ›" closes it and opens Find', () => {
    const onOpenSearch = vi.fn();
    render(<Host phone light={HOME} initialOpen onOpenSearch={onOpenSearch} />);
    fireEvent.click(screen.getByTestId('masthead-light-another'));
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
  });

  it('is controlled: a closed state from the shell (closeShellLayers) closes it', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <MastheadToday
        phone light={HOME} origin={null} homePlace="Durham" popoverOpen onPopoverOpenChange={onChange}
        onSetPostcode={vi.fn()}
      />,
    );
    expect(screen.getByTestId('masthead-light-popover')).toBeInTheDocument();
    rerender(
      <MastheadToday
        phone light={HOME} origin={null} homePlace="Durham" popoverOpen={false} onPopoverOpenChange={onChange}
        onSetPostcode={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
  });

  it('leaves the Tab order while the search panel covers it', () => {
    render(<Host phone light={HOME} searchOpen />);
    expect(screen.getByTestId('masthead-light-button')).toHaveAttribute('tabindex', '-1');
  });
});

describe('MastheadToday — focus when the saved postcode takes the nudge away', () => {
  it.each([[true, 'light button'], [false, 'menu']])('phone=%s hands focus to the %s, never <body>', (phone) => {
    const { rerender } = render(<Host phone={phone} light={null} homePlace={null} />);
    act(() => screen.getByTestId('masthead-set-postcode').focus());
    rerender(<Host phone={phone} light={HOME} homePlace="Durham" />);
    const target = phone ? screen.getByTestId('masthead-light-button') : screen.getByTestId('menu');
    expect(document.activeElement).toBe(target);
  });

  it('does not pull focus when the nudge never held it', () => {
    const { rerender } = render(<Host light={null} homePlace={null} />);
    act(() => screen.getByTestId('outside').focus());
    rerender(<Host light={HOME} homePlace="Durham" />);
    expect(document.activeElement).toBe(screen.getByTestId('outside'));
  });

  it('resolves the dialog\'s return target to the fallback once the nudge is gone, and to null with no fallback', () => {
    const onSetPostcode = vi.fn();
    const { rerender } = render(
      <MastheadToday
        light={null} origin={null} homePlace={null} popoverOpen={false} onPopoverOpenChange={vi.fn()}
        onSetPostcode={onSetPostcode}
      />,
    );
    fireEvent.click(screen.getByTestId('masthead-set-postcode'));
    rerender(
      <MastheadToday
        light={HOME} origin={null} homePlace="Durham" popoverOpen={false} onPopoverOpenChange={vi.fn()}
        onSetPostcode={onSetPostcode}
      />,
    );
    expect(onSetPostcode.mock.calls[0][0]()).toBeNull();
  });
});

describe('MastheadFind — the phone button and the wide field', () => {
  it('the phone button names itself by its visible word and carries the shortcut hint', () => {
    const onOpen = vi.fn();
    render(<MastheadFind onOpen={onOpen} />);
    const button = screen.getByRole('button', { name: 'Find' });
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Meta+K Control+K');
    expect(button).not.toHaveAttribute('aria-label');
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('the wide field has no aria-label, names itself by its words, and shows the key cap', () => {
    const onOpen = vi.fn();
    render(<MastheadFindField onOpen={onOpen} />);
    const field = screen.getByTestId('window-first-search');
    expect(field).not.toHaveAttribute('aria-label');
    expect(field).toHaveTextContent('Find a place, region or day');
    expect(screen.getByTestId('window-first-search-key')).toHaveTextContent(/K/);
    fireEvent.click(field);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it.each([MastheadFind, MastheadFindField])('leaves the Tab order while the search panel covers it', (Find) => {
    const { rerender } = render(<Find onOpen={() => {}} />);
    expect(screen.getByTestId('window-first-search')).not.toHaveAttribute('tabindex');
    rerender(<Find onOpen={() => {}} searchOpen />);
    expect(screen.getByTestId('window-first-search')).toHaveAttribute('tabindex', '-1');
  });
});

describe('MastheadToday — an away place is always named, and capped', () => {
  const LONG = { id: 9, name: 'Northumberland', baseName: "St Mary's Lighthouse, Whitley Bay" };
  const css = readFileSync('src/index.css', 'utf8');

  it('carries the full name as the title and the group name, on a capped, ellipsised label', () => {
    render(<Host light={HOME} awayLight={AWAY} origin={LONG} />);
    const label = screen.getByTestId('masthead-today-label');
    expect(label).toHaveClass('wf-today-place');
    expect(label).toHaveAttribute('title', "Today at St Mary's Lighthouse, Whitley Bay");
    expect(screen.getByTestId('masthead-today')).toHaveAttribute('aria-label', "Today at St Mary's Lighthouse, Whitley Bay");
    expect(css).toMatch(/\.wf-today-place \{[^}]*max-width: 240px;[^}]*text-overflow: ellipsis/);
  });

  it('hides only HOME\'s "Today" under 760px, never an away name', () => {
    expect(css).toMatch(/\.wf-today-label:not\(\.wf-today-place\),/);
    render(<Host light={HOME} />);
    expect(screen.getByTestId('masthead-today-label')).not.toHaveClass('wf-today-place');
  });

  it('gives Ask first claim on a desktop row (260px floor from 1024) and lets Find shrink', () => {
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\s*\.wf-mast-wide \.wf-mast-askwrap \{ min-width: 260px; \}/);
    expect(css).not.toMatch(/wf-today-blue/);
  });
});
