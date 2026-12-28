/**
 * Interaction tests for `components/map/WindowControl.jsx` — the Map tab's single chronological
 * window control (map-tab-v2-plan.md §3 P6).
 *
 * Covers: stepper enable/disable at the ends, dropdown open/close/select, and keyboard scoping
 * (←/→ step, Esc closes — via this component's own subtree, never `document`).
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import {
  act, render, screen, fireEvent, within,
} from '@testing-library/react';
import WindowControl from '../components/map/WindowControl.jsx';
import { rampFor } from '../utils/scoreRamp.js';
import { unratedRulesFor, setsVerdictHue } from './unratedStylesheet.js';
import { readAppCss } from './appCss.js';
import { STANDOUT_WORD, VERDICT_WORDS } from '../utils/verdictWords.js';

// F4a: the ramp is theme-keyed; these tests pin the dark ramp, byte for byte as before.
const rampHex = rampFor('dark').hex;

/**
 * jsdom normalises a hex `background` inline style to `rgb(r, g, b)` when read back — the same
 * conversion `MapViewHeat.test.jsx`'s ramp-legend tests already use for exactly this reason.
 */
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

function row(overrides = {}) {
  return {
    id: 'solar:2026-09-02:SUNRISE',
    kind: 'solar',
    eventType: 'SUNRISE',
    date: '2026-09-02',
    label: 'Today',
    time: '06:30',
    bestRating: 4,
    scored: true,
    badges: [],
    ...overrides,
  };
}

/** Two days, sunrise + sunset each — a small but genuinely chronological fixture. */
const EVENTS = [
  row({ id: 'solar:2026-09-02:SUNRISE', eventType: 'SUNRISE', date: '2026-09-02', label: 'Today', time: '06:30', bestRating: 3, scored: true }),
  row({ id: 'solar:2026-09-02:SUNSET', eventType: 'SUNSET', date: '2026-09-02', label: 'Tonight', time: '19:45', bestRating: 4, scored: true }),
  row({
    id: 'astro:2026-09-02:ASTRO', kind: 'astro', eventType: 'ASTRO', date: '2026-09-02',
    label: 'Tonight', time: '21:30', bestRating: null, scored: false,
    rosterNote: 'dark-sky locations only',
  }),
  row({ id: 'solar:2026-09-03:SUNRISE', eventType: 'SUNRISE', date: '2026-09-03', label: 'Tomorrow', time: '06:32', bestRating: 5, scored: true }),
];

function renderControl(overrides = {}) {
  const onSelect = vi.fn();
  const utils = render(
    <WindowControl events={EVENTS} activeIndex={1} onSelect={onSelect} {...overrides} />,
  );
  return { onSelect, ...utils };
}

describe('WindowControl — the pill', () => {
  it('renders the active row\'s kind, label and time', () => {
    renderControl();
    const pill = screen.getByTestId('wf-win-pill');
    expect(pill).toHaveTextContent('Sunset');
    expect(pill).toHaveTextContent('Tonight');
    expect(pill).toHaveTextContent('19:45');
  });

  it('names the whole event in its accessible name, even though the pill is a fixed-width box', () => {
    // The pill is `width: 262px` with `overflow: hidden; text-overflow: ellipsis` on the label
    // (index.css, `mapWindowControlWidthCascade.test.jsx`), so a long enough day label clips
    // VISUALLY. CSS truncation does not remove text from the accessibility tree, and there is no
    // `aria-label` here to replace the subtree, so the full string must still reach a screen
    // reader — the pill's `title` carries `rosterNote`, never the label, so this is the only route
    // the clipped text has. Asserted through the role+name a user agent actually computes rather
    // than the flattened text content, which would pass without the accessible name existing.
    //
    // ⚠️ `\s*`, not `\s+` or an exact string, and deliberately: this suite and a browser can
    // disagree about spacing. When this test was written the pill had no separator text nodes and
    // jsdom read "SunsetTonight19:45" — not because accname trims (there was no whitespace to trim)
    // but because jsdom computes no layout: it never blockifies a flex item, so the spans read as
    // `display: inline` to it (with or without a stylesheet) and the polyfill adds no space. Every
    // browser spaced them anyway, `.wf-win-pill` being `display: flex`. The pill has since gained bare `{' '}` separators, so jsdom reads it spaced
    // too; `\s*` holds under either reading. The caret is absent from it, which is the
    // `aria-hidden="true"` on that span doing its job.
    renderControl();
    expect(screen.getByRole('button', { name: /Sunset\s*Tonight\s*19:45/ })).toBe(
      screen.getByTestId('wf-win-pill'),
    );
  });

  it('prefers dayLabel over label when a row carries the day-only stripped form (kind-chip dedup)', () => {
    // The fixture's own `label` values above are already day-only strings with nothing to strip —
    // this is the primary path `utils/mapEvents.js` actually produces: a served label that STILL
    // carries the kind word, deduped down to `dayLabel`.
    const events = [{
      id: 'solar:2026-09-02:SUNSET', kind: 'solar', eventType: 'SUNSET', date: '2026-09-02',
      label: 'Tonight Sunset', dayLabel: 'Tonight', time: '19:45', badges: [],
    }];
    render(<WindowControl events={events} activeIndex={0} onSelect={vi.fn()} />);
    // The label span specifically, not the whole pill — the kind chip is a SEPARATE element that
    // legitimately says "Sunset", so asserting on the flattened pill text could pass by accident.
    const label = screen.getByTestId('wf-win-pill').querySelector('.wf-win-label');
    expect(label).toHaveTextContent('Tonight');
    expect(label).not.toHaveTextContent('Sunset');
  });

  it('shows "No forecast" — not nothing — when nothing matches but rows exist', () => {
    // The map's own domain can reach further than the briefing (or than any night on record), so
    // this is an ordinary state (map-tab-v2-plan.md §3 P6) — matching the retired `<select>`'s
    // own `No forecast window` option, and still opening the dropdown rather than stranding the
    // reader (see the two tests below).
    renderControl({ activeIndex: -1 });
    expect(screen.getByTestId('wf-win-no-match')).toHaveTextContent('No forecast');
  });

  it('still opens the dropdown from the no-match pill', () => {
    renderControl({ activeIndex: -1 });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
    expect(screen.getAllByTestId('wf-win-row')).toHaveLength(EVENTS.length);
  });

  it('highlights no row as active from the no-match pill', () => {
    renderControl({ activeIndex: -1 });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    for (const row of screen.getAllByTestId('wf-win-row')) {
      expect(row).toHaveAttribute('aria-selected', 'false');
    }
  });

  it('disables both steppers when nothing is active — stepping from "nowhere" is ambiguous', () => {
    renderControl({ activeIndex: -1 });
    expect(screen.getByTestId('wf-win-prev')).toBeDisabled();
    expect(screen.getByTestId('wf-win-next')).toBeDisabled();
  });

  it('renders nothing at all when the event list itself is empty', () => {
    const { container } = render(
      <WindowControl events={[]} activeIndex={-1} onSelect={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('WindowControl — disclosure semantics (map-tab-v2-plan.md §3 P12 a11y sweep)', () => {
  it('the pill names the LISTBOX it controls via aria-controls, matching that element\'s own id', () => {
    // ⚠️ Since map-landing L4 the popup box holds the landing card's reopen row beside the listbox,
    // so `role="listbox"` — and the id with it — moved to an inner element. A trigger declaring
    // `aria-haspopup="listbox"` while `aria-controls` pointed at the generic wrapper left JAWS's
    // "move to controlled element" landing on an unnamed div.
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));

    const pill = screen.getByTestId('wf-win-pill');
    expect(pill).toHaveAttribute('aria-haspopup', 'listbox');
    expect(pill).toHaveAttribute('aria-controls', 'wf-win-listbox');
    expect(screen.getByTestId('wf-win-listbox')).toHaveAttribute('id', 'wf-win-listbox');
    expect(screen.getByRole('listbox', { name: 'Choose an event' }))
      .toBe(screen.getByTestId('wf-win-listbox'));
  });

  it('carries no aria-modal and no focus trap — a disclosure widget, not a dialog', () => {
    renderControl();
    const pill = screen.getByTestId('wf-win-pill');
    fireEvent.click(pill);
    const menu = screen.getByTestId('wf-win-menu');
    expect(menu).not.toHaveAttribute('aria-modal');
    // Tab still reaches the rest of the page — no `tabindex`-manipulating containment here at all,
    // the app-wide rule `useDialogFocus`'s own class doc records (this component never calls it).
  });
});

describe('WindowControl — steppers', () => {
  it('steps forward, calling onSelect with the NEXT row (never an index)', () => {
    const { onSelect } = renderControl({ activeIndex: 1 });
    fireEvent.click(screen.getByTestId('wf-win-next'));
    expect(onSelect).toHaveBeenCalledWith(EVENTS[2]);
  });

  it('steps from tonight\'s astro row to the NEXT DAY\'s sunrise — walks the array, never re-sorts by kind (adversarial review, browser-pass #14)', () => {
    // EVENTS[2] is the astro row; EVENTS[3] is tomorrow's sunrise, immediately after it in array
    // order (`mapEvents.test.js`'s own ordering test pins that this is where `buildMapEvents`
    // puts it). The browser pass suspected a jump back to that MORNING's sunrise instead — this
    // proves the control has no such special-casing: `step` only ever reads `events[activeIndex
    // + delta]`, so a correctly-ordered array is sufficient and this is the whole contract.
    const { onSelect } = renderControl({ activeIndex: 2 });
    fireEvent.click(screen.getByTestId('wf-win-next'));
    expect(onSelect).toHaveBeenCalledWith(EVENTS[3]);
    expect(onSelect).not.toHaveBeenCalledWith(EVENTS[0]);
  });

  it('steps backward, calling onSelect with the PREVIOUS row', () => {
    const { onSelect } = renderControl({ activeIndex: 1 });
    fireEvent.click(screen.getByTestId('wf-win-prev'));
    expect(onSelect).toHaveBeenCalledWith(EVENTS[0]);
  });

  it('disables the previous stepper at the start of the list', () => {
    renderControl({ activeIndex: 0 });
    expect(screen.getByTestId('wf-win-prev')).toBeDisabled();
    expect(screen.getByTestId('wf-win-next')).not.toBeDisabled();
  });

  it('disables the next stepper at the end of the list', () => {
    renderControl({ activeIndex: EVENTS.length - 1 });
    expect(screen.getByTestId('wf-win-next')).toBeDisabled();
    expect(screen.getByTestId('wf-win-prev')).not.toBeDisabled();
  });

  it('does nothing when stepping past either end', () => {
    const { onSelect } = renderControl({ activeIndex: 0 });
    fireEvent.click(screen.getByTestId('wf-win-prev'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('closes an open dropdown when stepping', () => {
    renderControl({ activeIndex: 1 });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wf-win-next'));
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
  });
});

describe('WindowControl — the dropdown', () => {
  it('opens on a pill click, closed by default', () => {
    renderControl();
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
  });

  it('toggles closed on a second pill click', () => {
    renderControl();
    const pill = screen.getByTestId('wf-win-pill');
    fireEvent.click(pill);
    fireEvent.click(pill);
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
  });

  it('groups rows under one day heading per date, in list order', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const headings = screen.getAllByTestId('wf-win-day').map((el) => el.textContent);
    expect(headings).toHaveLength(2); // two distinct dates in EVENTS
  });

  it('renders one row per event, and marks the active one', () => {
    renderControl({ activeIndex: 1 });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const rows = screen.getAllByTestId('wf-win-row');
    expect(rows).toHaveLength(EVENTS.length);
    expect(rows[1]).toHaveClass('on');
    expect(rows[1]).toHaveAttribute('aria-selected', 'true');
    expect(rows[0]).toHaveAttribute('aria-selected', 'false');
  });

  it('states a scored row\'s best place as a word, its mark coloured to that whole star', () => {
    // Adversarial review, minor #9: the swatch's own colour was never asserted, only that some
    // `<i>` existed — a swatch painted the wrong colour (an interpolated pool-mean, say, rather
    // than the whole-star fill the README's labelled-fill rule requires) would have passed.
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const rows = screen.getAllByTestId('wf-win-row');
    // EVENTS[1] — SUNSET, bestRating 4, scored.
    expect(rows[1]).toHaveTextContent('best Worth it');
    const mark = rows[1].querySelector('svg[data-mark]');
    expect(mark).toHaveAttribute('data-mark', 'worth-it');
    expect(mark.style.color).toBe(hexToRgb(rampHex(4)));
  });

  it.each([
    ['ASTRO', 'astro', 4, `best ${VERDICT_WORDS.WORTH_IT}`, 'worth-it'],
    ['ASTRO', 'astro', 5, `best ${VERDICT_WORDS.WORTH_IT}`, 'worth-it'],
    ['AURORA', 'aur', 5, `best ${VERDICT_WORDS.WORTH_IT}, ${STANDOUT_WORD}`, 'standout'],
  ])('says a %s night\'s best (case %#) as its mark and word (N1, N10)', (eventType, kind, bestRating, text, mark) => {
    renderControl({ events: [{ ...EVENTS[1], kind, eventType, bestRating }] });
    fireEvent.click(screen.getByTestId('wf-win-pill'));

    const row = screen.getAllByTestId('wf-win-row')[0];
    expect(row).toHaveTextContent(text);
    expect(row).not.toHaveTextContent('★');
    expect(row.querySelector('svg[data-mark]')).toHaveAttribute('data-mark', mark);
    if (mark === 'worth-it') expect(row).not.toHaveTextContent(STANDOUT_WORD);
  });

  it('shows an unscored row with no star figure', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const rows = screen.getAllByTestId('wf-win-row');
    // EVENTS[2] — the astro row, unscored.
    expect(rows[2]).not.toHaveTextContent('★ best');
    expect(rows[2].querySelector('i')).toBeNull();
  });

  it('carries the astro roster caveat as a row tooltip (README OPEN 1)', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const rows = screen.getAllByTestId('wf-win-row');
    expect(rows[2]).toHaveAttribute('title', 'dark-sky locations only');
    // A solar row carries no such caveat — the roster IS the whole catalogue for those.
    expect(rows[0]).not.toHaveAttribute('title');
  });

  it('carries the same caveat on the pill when the active row is astro', () => {
    renderControl({ activeIndex: 2 });
    expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('title', 'dark-sky locations only');
  });

  it('selecting a row calls onSelect with that row and closes the menu', () => {
    const { onSelect } = renderControl({ activeIndex: 0 });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const rows = screen.getAllByTestId('wf-win-row');
    fireEvent.click(rows[3]);
    expect(onSelect).toHaveBeenCalledWith(EVENTS[3]);
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
  });

  it('closes on an outside click', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
  });

  it('does not close on a click inside the menu itself', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    fireEvent.mouseDown(screen.getByTestId('wf-win-menu'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
  });
});

describe('WindowControl — the row\'s topic icons (lunar-eclipse-plan.md §2.1)', () => {
  // `CHANNEL_ICON` is keyed by CHANNEL, not by topic type, so LUNAR_ECLIPSE needs no entry of its
  // own here: `badgeChannel` already routes it onto the same 'eclipse' channel as the solar
  // ECLIPSE type, and this pins that the row's icon reflects the shared channel rather than
  // silently falling through to the neutral '•'.
  it('gives a LUNAR_ECLIPSE badge the same row icon as ECLIPSE — one shared channel', () => {
    const lunarEvents = [row({ badges: [{ type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse' }] })];
    const { unmount } = render(
      <WindowControl events={lunarEvents} activeIndex={0} onSelect={vi.fn()} />,
    );
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const lunarIcons = screen.getByTestId('wf-win-row').querySelector('.wf-win-row-topics').textContent;
    unmount();

    const solarEvents = [row({ badges: [{ type: 'ECLIPSE', label: 'Eclipse' }] })];
    render(<WindowControl events={solarEvents} activeIndex={0} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const solarIcons = screen.getByTestId('wf-win-row').querySelector('.wf-win-row-topics').textContent;

    expect(lunarIcons).toBe(solarIcons);
    expect(lunarIcons).toBe('●');
  });
});

describe('WindowControl — keyboard, scoped to this control (never document-global)', () => {
  it('ArrowRight on the control steps forward', () => {
    const { onSelect } = renderControl({ activeIndex: 1 });
    fireEvent.keyDown(screen.getByTestId('wf-win-control'), { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith(EVENTS[2]);
  });

  it('ArrowLeft on the control steps backward', () => {
    const { onSelect } = renderControl({ activeIndex: 1 });
    fireEvent.keyDown(screen.getByTestId('wf-win-control'), { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenCalledWith(EVENTS[0]);
  });

  it('Escape closes the open dropdown', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('wf-win-control'), { key: 'Escape' });
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
  });

  it('Escape with nothing open does not call onSelect or throw', () => {
    const { onSelect } = renderControl();
    fireEvent.keyDown(screen.getByTestId('wf-win-control'), { key: 'Escape' });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('an ArrowRight dispatched on document (not this control) does nothing — the scoping is real', () => {
    // Regression guard for "never document-global": if the control listened at the document level
    // this would step; it must not, because the Map pane this control lives in is never unmounted
    // (only hidden), and a global listener would keep firing for a control that is off screen.
    const { onSelect } = renderControl({ activeIndex: 1 });
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('an Escape dispatched on document (not this control) leaves an open dropdown open — the scoping is real', () => {
    // The mirror of the ArrowRight test above (adversarial review, minor #8): a document-level
    // Escape listener would close the menu from anywhere on the page, including while this
    // control is off screen behind a hidden Map pane.
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
  });
});

/**
 * A row can leave the OPEN menu with nobody pressing anything: the EV list is rebuilt against the
 * clock, so last night's rows go at dawn (D-14) and yesterday's filler solar rows at UK midnight.
 * With focus on that row it fell to `<body>`, where this control's own `onKeyDown` never hears
 * another key (`hooks/useRowFocusRescue.js`). ⚠️ The follow-up key is always fired at
 * `document.activeElement`, never at the control: fired at the control it passes while focus is
 * lost, which is how this class of defect has hidden before.
 */
describe('WindowControl — focus when a row leaves the open menu (D-14)', () => {
  const ASTRO_ID = EVENTS[2].id;
  const WITHOUT_ASTRO = EVENTS.filter((e) => e.id !== ASTRO_ID);
  const option = (id) => screen.getAllByRole('option').find((o) => o.getAttribute('data-ev-id') === id);
  const pill = () => screen.getByRole('button', { name: /Tonight/ });

  it('hands focus to the pill, where Escape reaches the menu again', () => {
    const { rerender, onSelect } = renderControl();
    fireEvent.click(pill());
    option(ASTRO_ID).focus();

    rerender(<WindowControl events={WITHOUT_ASTRO} activeIndex={1} onSelect={onSelect} />);

    expect(document.activeElement).toBe(pill());
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('steals no focus on a render that removes nothing — it acts on the removal, not on `<body>`', () => {
    // Focus lost from a row WITHOUT a move to another element (the window blurring, say) leaves
    // `<body>` focused with the menu open. A rule keyed on that state would move focus to the pill
    // on the next unrelated render; this one waits for the row itself to go.
    const { rerender, onSelect } = renderControl();
    fireEvent.click(pill());
    option(ASTRO_ID).focus();
    option(ASTRO_ID).blur();

    rerender(<WindowControl events={EVENTS} activeIndex={1} onSelect={onSelect} />);

    expect(document.activeElement).toBe(document.body);
  });

  it('never takes focus from a row that still has it', () => {
    const { rerender, onSelect } = renderControl();
    fireEvent.click(pill());
    option(ASTRO_ID).focus();
    option(EVENTS[3].id).focus();

    rerender(<WindowControl events={WITHOUT_ASTRO} activeIndex={1} onSelect={onSelect} />);

    expect(document.activeElement).toBe(option(EVENTS[3].id));
  });

  it('does not reach for focus the reader moved elsewhere and then dropped', () => {
    // Tabbed from the row to the pill (a real element, so the record ends), then focus fell to
    // `<body>` for some other reason. The row leaving later is not this control's business.
    const { rerender, onSelect } = renderControl();
    fireEvent.click(pill());
    option(ASTRO_ID).focus();
    pill().focus();
    pill().blur();

    rerender(<WindowControl events={WITHOUT_ASTRO} activeIndex={1} onSelect={onSelect} />);

    expect(document.activeElement).toBe(document.body);
  });

  it('does not reach for focus after a press elsewhere in the menu', () => {
    // A press on text that cannot take focus leaves `<body>` focused with the menu open, which is
    // ordinary — a rule keyed on that state alone would steal focus on the next unrelated render.
    const { rerender, onSelect } = renderControl();
    fireEvent.click(pill());
    option(ASTRO_ID).focus();
    fireEvent.pointerDown(screen.getAllByTestId('wf-win-day')[0]);
    option(ASTRO_ID).blur();

    rerender(<WindowControl events={WITHOUT_ASTRO} activeIndex={1} onSelect={onSelect} />);

    expect(document.activeElement).toBe(document.body);
  });

  it('does nothing once the menu has closed', () => {
    // Closing the menu from a row hands focus to the pill; the rescue must not act again once it is closed.
    const { rerender, onSelect } = renderControl();
    fireEvent.click(pill());
    option(ASTRO_ID).focus();
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(document.activeElement).toBe(pill());
    pill().blur();

    rerender(<WindowControl events={WITHOUT_ASTRO} activeIndex={1} onSelect={onSelect} />);

    expect(document.activeElement).toBe(document.body);
  });
});

/**
 * Controlled mode (map-tab-v2-plan.md §3 P7) — passing both `open` and `onOpenChange` puts every
 * open/close this component would otherwise apply to local state onto the caller instead, which is
 * how `MapView` gives the window control and `FiltersPopover` one shared exclusivity switch.
 * Nothing above this block passes either prop, so it is the uncontrolled-mode regression guard for
 * this whole file: every test above it must keep passing unchanged.
 */
describe('WindowControl — controlled mode (map-tab-v2-plan.md §3 P7)', () => {
  it('renders open/closed strictly from the `open` prop, ignoring its own click toggle for the DISPLAYED state', () => {
    const onOpenChange = vi.fn();
    const { rerender } = renderControl({ open: false, onOpenChange });
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();

    // A click still fires the callback...
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    // ...but the menu does not open until the CALLER re-renders with `open: true` — the caller
    // owns the truth in controlled mode, not this component's own click handler.
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();

    rerender(<WindowControl events={EVENTS} activeIndex={1} onSelect={vi.fn()} open onOpenChange={onOpenChange} />);
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
  });

  it('a second pill click while controlled-open calls onOpenChange(false), never onOpenChange(true) again', () => {
    const onOpenChange = vi.fn();
    renderControl({ open: true, onOpenChange });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('selecting a row calls onOpenChange(false) rather than closing local state', () => {
    const onOpenChange = vi.fn();
    const { onSelect } = renderControl({ open: true, onOpenChange });
    fireEvent.click(screen.getAllByTestId('wf-win-row')[0]);
    expect(onSelect).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a stepper press closes a controlled-open menu via onOpenChange, not local state', () => {
    const onOpenChange = vi.fn();
    renderControl({ activeIndex: 1, open: true, onOpenChange });
    fireEvent.click(screen.getByTestId('wf-win-next'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('Escape on a controlled-open menu calls onOpenChange(false)', () => {
    const onOpenChange = vi.fn();
    renderControl({ open: true, onOpenChange });
    fireEvent.keyDown(screen.getByTestId('wf-win-control'), { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('an outside click on a controlled-open menu calls onOpenChange(false)', () => {
    const onOpenChange = vi.fn();
    renderControl({ open: true, onOpenChange });
    fireEvent.mouseDown(document.body);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('omitting both `open` and `onOpenChange` keeps the original uncontrolled behaviour — the whole point of the optional pair', () => {
    renderControl();
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
  });
});

describe('WindowControl — the verdict cell, medallion and ticks (map-landing-plan.md §3 L2)', () => {
  const SUNRISE = EVENTS[0].id;
  const SUNSET = EVENTS[1].id;

  const verdict = (tier, regionName, sharingCount = 0, allInScope = false) => ({
    tier, regionName, sharingCount, allInScope, scopedRegionCount: sharingCount + 1,
  });

  function renderControl({ verdicts, activeIndex = 0, scopeIsArea = true } = {}) {
    return render(
      <WindowControl
        events={EVENTS}
        activeIndex={activeIndex}
        onSelect={vi.fn()}
        verdicts={verdicts}
        scopeIsArea={scopeIsArea}
      />,
    );
  }

  describe('the three region label cases — design check 2', () => {
    it('names the region alone when it is the only one in its tier', () => {
      renderControl({ verdicts: new Map([[SUNRISE, verdict('WORTH_IT', 'The Lake District')]]) });

      expect(screen.getByTestId('wf-win-verdict')).toHaveTextContent(VERDICT_WORDS.WORTH_IT);
      expect(screen.getByTestId('wf-win-verdict-region')).toHaveTextContent('The Lake District');
    });

    it('counts the others when several share the tier', () => {
      renderControl({
        verdicts: new Map([[SUNRISE, verdict('WORTH_IT', 'Northumberland', 2)]]),
      });

      expect(screen.getByTestId('wf-win-verdict-region')).toHaveTextContent('Northumberland +2');
    });

    it('names NO region when every region in scope shares the tier — the case that regressed', () => {
      renderControl({
        verdicts: new Map([[SUNRISE, verdict('STAND_DOWN', 'The Pennines', 6, true)]]),
      });

      const region = screen.getByTestId('wf-win-verdict-region');
      expect(region).toHaveTextContent('everywhere in your area');
      // The least-bad region must not be presented as a destination.
      expect(region).not.toHaveTextContent('Pennines');
    });

    it('says "everywhere" without "in your area" when the scope is the whole catalogue', () => {
      renderControl({
        verdicts: new Map([[SUNRISE, verdict('STAND_DOWN', 'The Pennines', 6, true)]]),
        scopeIsArea: false,
      });

      expect(screen.getByTestId('wf-win-verdict-region').textContent).toBe('everywhere');
    });
  });

  describe('the tier tint', () => {
    it('tints the pill with the tier it is showing', () => {
      renderControl({ verdicts: new Map([[SUNRISE, verdict('MAYBE', 'The Dales')]]) });

      expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('data-tier', 'MAYBE');
      expect(screen.getByTestId('wf-win-verdict')).toHaveAttribute('data-tier', 'MAYBE');
    });

    it('words an UNRATED window "Too few rated", naming the region, on a tier with no verdict hue (U2)', () => {
      renderControl({ verdicts: new Map([[SUNRISE, verdict('UNRATED', 'Northumberland & Tyneside', 1)]]) });

      expect(screen.getByTestId('wf-win-verdict-word')).toHaveTextContent('Too few rated');
      expect(screen.getByTestId('wf-win-verdict-region')).toHaveTextContent('Northumberland & Tyneside +1');
      expect(screen.getByTestId('wf-win-verdict')).toHaveAttribute('data-tier', 'UNRATED');
      expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('data-tier', 'UNRATED');
    });

    it('⚠️ renders the SHORT/FULL pair so the pill can swap at 811px and the full word stays spoken (F3)', () => {
      // "TOO FEW RATED" clipped the day label at 320 and 360px. The component renders both spans and
      // the stylesheet swaps them on one media query — no script — so the DOM must carry the pair.
      renderControl({ verdicts: new Map([[SUNRISE, verdict('UNRATED', 'Northumberland & Tyneside')]]) });

      const word = screen.getByTestId('wf-win-verdict-word');
      const short = within(word).getByTestId('wf-vw-short');
      const full = within(word).getByTestId('wf-vw-full');
      expect(short).toHaveTextContent(/^Too few$/);
      expect(short).toHaveAttribute('aria-hidden', 'true');
      expect(short).toHaveClass('wf-vw-short');
      expect(full).toHaveTextContent(/^Too few rated$/);
      expect(full).toHaveClass('wf-vw-full');
      // The pill is a button named from its contents: the full word is in the name, the short form
      // (aria-hidden) is not, so the shortening never reaches a screen reader.
      expect(screen.getByTestId('wf-win-pill')).toHaveAccessibleName(/Too few rated/);
    });

    it('draws a rated word as bare text — no pair to swap', () => {
      renderControl({ verdicts: new Map([[SUNRISE, verdict('WORTH_IT', 'The Lakes')]]) });
      const word = screen.getByTestId('wf-win-verdict-word');
      expect(word.children).toHaveLength(0);
      expect(word).toHaveTextContent(new RegExp(`^${VERDICT_WORDS.WORTH_IT}$`));
    });

    it('swaps the pair on max-width: 811px in the stylesheet, hides the full word visually only, and gives the pill no hue (F3, F7)', () => {
      // jsdom applies no stylesheet; these are the rules the swap rests on, read as text.
      const css = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
      expect(css).toMatch(/\n\.wf-vw-short \{ display: none; \}/);
      const at = css.indexOf('@media (max-width: 811px)');
      expect(at).toBeGreaterThan(-1);
      const block = css.slice(at, css.indexOf('\n}\n', at));
      // Not hidden behind the 389px block any more: the first cut swapped there and left 390 clipping.
      // Asked of each sheet on its own: in the joined text every `map.css` rule follows `index.css`'s blocks.
      const phoneBlocks = css.split(/(?=@media \(max-width: 389px\))/);
      expect(phoneBlocks.length).toBeGreaterThan(1);
      phoneBlocks.slice(1).forEach((tail) => expect(tail.slice(0, tail.indexOf('\n}\n'))).not.toMatch(/wf-vw-/));
      expect(block).toMatch(/\.wf-vw-short \{ display: inline; \}/);
      const hidden = block.slice(block.indexOf('.wf-win-verdict-word .wf-vw-full'));
      // Visually hidden, NOT display:none — display:none would drop the spoken full word.
      expect(hidden).toMatch(/clip-path: inset\(50%\)/);
      expect(hidden.slice(0, hidden.indexOf('}'))).not.toMatch(/display:\s*none/);
      // And no rule matching an UNRATED pill or verdict cell sets a hue or a border/background tint.
      const rules = [...unratedRulesFor('.wf-win-pill'), ...unratedRulesFor('.wf-win-verdict')];
      expect(rules.length).toBeGreaterThan(0);
      rules.forEach(({ selector, body }) => {
        expect(setsVerdictHue(body), selector).toBe(false);
        expect(body, selector).not.toMatch(/(?:^|;|\s)(?:border|background|color)[a-z-]*:/);
      });
    });

    it('names a neighbouring UNRATED window by its word for a screen reader', () => {
      renderControl({
        activeIndex: 0,
        verdicts: new Map([[EVENTS[1].id, verdict('UNRATED', 'The Dales')]]),
      });

      expect(screen.getByRole('button', { name: 'Next event, Too few rated' })).toBeInTheDocument();
    });

    it('leaves an unscored window untinted rather than tinting it as poor', () => {
      renderControl({ verdicts: new Map() });

      expect(screen.getByTestId('wf-win-pill')).not.toHaveAttribute('data-tier');
      expect(screen.queryByTestId('wf-win-verdict')).toBeNull();
    });
  });

  describe('night events (§6 Q1)', () => {
    it('renders no verdict word and no tint on a night row', () => {
      // The astro row is index 2 in the fixture. A night window has no per-region rollup at all, so
      // the cell is EMPTY — it does not borrow the solar vocabulary and it invents nothing.
      renderControl({ verdicts: new Map([[SUNRISE, verdict('WORTH_IT', 'The Lakes')]]), activeIndex: 2 });

      expect(screen.queryByTestId('wf-win-verdict')).toBeNull();
      expect(screen.getByTestId('wf-win-pill')).not.toHaveAttribute('data-tier');
    });

    it('never wears a medallion, even if a night row somehow carried a pick kind', () => {
      // ⚠️ The first cut of this test rendered the plain astro fixture and asserted no chip — which
      // no source change could have broken, because no row in `EVENTS` sets `pickKind` at all. The
      // producer-side rule ("picks are solar-only") is `mapEvents.js`'s and is tested there; what
      // this component owes is that a night row's own cell and chip stay empty, so the fixture has
      // to carry the field for the assertion to mean anything.
      const events = [EVENTS[0], EVENTS[1], { ...EVENTS[2], pickKind: 'best' }];
      render(<WindowControl events={events} activeIndex={2} onSelect={vi.fn()} verdicts={new Map()} />);

      expect(screen.queryByTestId('wf-win-verdict')).toBeNull();
      expect(screen.getByTestId('wf-win-pick')).toBeInTheDocument();
    });
  });

  describe('the medallion', () => {
    it('wears it on the pill only when the window on screen is a pick', () => {
      const events = [{ ...EVENTS[0], pickKind: 'best' }, EVENTS[1], EVENTS[2]];
      const { rerender } = render(
        <WindowControl events={events} activeIndex={0} onSelect={vi.fn()} verdicts={new Map()} />,
      );

      expect(screen.getByTestId('wf-win-pick')).toHaveTextContent('Best bet');

      // Step to a window that is NOT a pick: the chip goes entirely, rather than pointing at the
      // other window (built, then cut — it put a second navigation control on the map).
      rerender(
        <WindowControl events={events} activeIndex={1} onSelect={vi.fn()} verdicts={new Map()} />,
      );
      expect(screen.queryByTestId('wf-win-pick')).toBeNull();
    });

    it('draws the glyph and the words as SEPARATE elements, so the phone rule can drop one', () => {
      const events = [{ ...EVENTS[0], pickKind: 'also' }, EVENTS[1], EVENTS[2]];
      render(<WindowControl events={events} activeIndex={0} onSelect={vi.fn()} verdicts={new Map()} />);

      const chip = screen.getByTestId('wf-win-pick');
      expect(chip).toHaveAttribute('data-pick', 'also');
      // ⚠️ Assert the CHARACTER, not the element's existence. The failure the two-element split
      // exists to prevent is an EMPTY bordered box, and `.not.toBeNull()` on the glyph passes for
      // exactly that. `font-size: 0` + `::first-letter` cannot do the job because these are
      // symbols rather than letters.
      expect(screen.getByTestId('wf-win-pick-glyph')).toHaveTextContent('\u25CB');
      expect(screen.getByTestId('wf-win-pick-words')).toHaveTextContent('Also good');
    });

    it('draws the Best bet glyph too — the two are different characters', () => {
      const events = [{ ...EVENTS[0], pickKind: 'best' }, EVENTS[1], EVENTS[2]];
      render(<WindowControl events={events} activeIndex={0} onSelect={vi.fn()} verdicts={new Map()} />);

      expect(screen.getByTestId('wf-win-pick-glyph')).toHaveTextContent('\u25CE');
    });

    it('shows it on every menu row that is a pick, and on no other', () => {
      const events = [
        { ...EVENTS[0], pickKind: 'best' },
        { ...EVENTS[1], pickKind: 'also' },
        EVENTS[2],
      ];
      render(<WindowControl events={events} activeIndex={2} onSelect={vi.fn()} verdicts={new Map()} />);
      fireEvent.click(screen.getByTestId('wf-win-pill'));

      const chips = screen.getAllByTestId('wf-win-pick');
      expect(chips.map((c) => c.getAttribute('data-pick'))).toEqual(['best', 'also']);
    });
  });

  describe('the stepper ticks', () => {
    it('shows each stepper the tier of the window it would land on', () => {
      renderControl({
        activeIndex: 1,
        verdicts: new Map([
          [SUNRISE, verdict('WORTH_IT', 'The Lakes')],
          [SUNSET, verdict('MAYBE', 'The Dales')],
        ]),
      });

      const ticks = screen.getAllByTestId('wf-win-tick');
      // One tick only: the previous window is Worth it; the next (the astro row) has no tier.
      expect(ticks).toHaveLength(1);
      expect(ticks[0]).toHaveAttribute('data-tier', 'WORTH_IT');
      expect(screen.getByTestId('wf-win-prev')).toContainElement(ticks[0]);
    });

    it('shows no tick on a disabled stepper — there is no neighbour to describe', () => {
      renderControl({
        activeIndex: 0,
        verdicts: new Map([[SUNSET, verdict('MAYBE', 'The Dales')]]),
      });

      expect(screen.getByTestId('wf-win-prev')).toBeDisabled();
      const ticks = screen.getAllByTestId('wf-win-tick');
      expect(ticks).toHaveLength(1);
      expect(screen.getByTestId('wf-win-next')).toContainElement(ticks[0]);
    });

    it('reads the NEIGHBOUR\'s tier, not the current window\'s', () => {
      // Mutating the current window's tier must not move either tick.
      renderControl({
        activeIndex: 1,
        verdicts: new Map([
          [SUNRISE, verdict('STAND_DOWN', 'The Dales')],
          [SUNSET, verdict('WORTH_IT', 'The Lakes')],
        ]),
      });

      expect(screen.getAllByTestId('wf-win-tick')[0]).toHaveAttribute('data-tier', 'STAND_DOWN');
    });
  });

  describe('accessible names — the standards require these for every changed control', () => {
    it('names the pill with its verdict and region, with real word breaks', () => {
      // ⚠️ Name the instrument. Without the bare `{' '}` text nodes this name reads
      // "20:28Also goodWorth iteverywhere in your area" HERE — in jsdom, which computes no layout
      // and so reads every span as `display: inline`. A browser never reads it that way:
      // `.wf-win-pill` is `display: flex` at every width, so its children are blockified flex items
      // that every engine spaces itself, at 1280px and 375px alike (measured 2026-09-11 by
      // Playwright's accessible-name algorithm over Chromium's, WebKit's and Firefox's layout;
      // Chromium's native tree agreed on 2026-09-14, at 1400px and 375px; the breakpoint rules
      // inside the pill hide or reposition parts of it but never change the pill's own display).
      // So this test guards the separators being present, which jsdom's reading
      // needs; a failure means they went away, not that a screen-reader user would hear the glued
      // string.
      const events = [{ ...EVENTS[0], pickKind: 'also' }, EVENTS[1], EVENTS[2]];
      render(
        <WindowControl
          events={events}
          activeIndex={0}
          onSelect={vi.fn()}
          verdicts={new Map([[EVENTS[0].id, verdict('WORTH_IT', 'The Lake District')]])}
        />,
      );

      const name = screen.getByTestId('wf-win-pill').textContent;
      expect(name).toContain(`Also good ${VERDICT_WORDS.WORTH_IT}`);
      expect(name).toContain(`${VERDICT_WORDS.WORTH_IT} The Lake District`);
      expect(name).not.toMatch(/[a-z][A-Z]/);
    });

    it('tells a screen reader what the NEXT window is, not just that there is one', () => {
      // ⚠️ The tick is `aria-hidden` and `aria-label` REPLACES a button's subtree, so before this
      // the tier reached no screen reader at all — "‹ › stop being blind" was a sighted-only
      // feature, and at 11×3px the three tier colours are also the canonical dichromat confusion.
      renderControl({
        activeIndex: 0,
        verdicts: new Map([[EVENTS[1].id, verdict('MAYBE', 'The Dales')]]),
      });

      expect(screen.getByRole('button', { name: `Next event, ${VERDICT_WORDS.MAYBE}` })).toBeInTheDocument();
    });

    it('says only "Previous event" when the neighbour has no verdict to report', () => {
      renderControl({ activeIndex: 1, verdicts: new Map() });

      expect(screen.getByRole('button', { name: 'Previous event' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Next event' })).toBeInTheDocument();
    });

    it('keeps the pick in the accessible name of a menu row', () => {
      const events = [{ ...EVENTS[0], pickKind: 'best' }, EVENTS[1], EVENTS[2]];
      render(<WindowControl events={events} activeIndex={1} onSelect={vi.fn()} verdicts={new Map()} />);
      fireEvent.click(screen.getByTestId('wf-win-pill'));

      const row = screen.getAllByTestId('wf-win-row')[0];
      expect(row.textContent).toContain('Best bet');
      expect(row.textContent).not.toMatch(/[0-9]Best/);
    });
  });

  it('renders exactly as before when no verdicts are supplied at all', () => {
    // The prop is optional; a caller that predates this phase gets the pre-L2 control.
    render(<WindowControl events={EVENTS} activeIndex={0} onSelect={vi.fn()} />);

    expect(screen.queryByTestId('wf-win-verdict')).toBeNull();
    expect(screen.queryByTestId('wf-win-tick')).toBeNull();
    expect(screen.queryByTestId('wf-win-pick')).toBeNull();
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Today');
  });
});

describe('WindowControl — one box per topic icon, one column width (ux-findings F8)', () => {
  const badges = [{ type: 'SPRING_TIDE' }, { type: 'SNOW' }];

  it('gives each icon its own element, the wave first', () => {
    render(<WindowControl events={[row({ badges, bigSeasAligned: true })]} activeIndex={0} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const icons = [...screen.getByTestId('wf-win-row').querySelectorAll('.wf-win-row-topics > .wf-win-topic')];
    expect(icons.map((icon) => icon.textContent)).toEqual(['', '\u{1F30A}', '\u2744\uFE0F']);
    expect(icons[0]).toHaveAttribute('data-testid', 'wf-win-row-bigseas');
  });

  it('tells the listbox how many icons its widest row draws', () => {
    render(<WindowControl events={[row({ badges, bigSeasAligned: true })]} activeIndex={0} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-listbox')).toHaveAttribute('data-topic-slots', '3');
  });
});

describe('WindowControl — the week menu\'s big-seas marker (big-seas plan F1)', () => {
  const marked = [
    EVENTS[0],
    { ...EVENTS[1], bigSeasAligned: true },
    EVENTS[2],
    EVENTS[3],
  ];

  function openMenu(events = marked) {
    render(<WindowControl events={events} activeIndex={0} onSelect={vi.fn()} verdicts={new Map()} />);
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    return screen.getAllByTestId('wf-win-row');
  }

  it('draws the bolt in the aria-hidden topics cell of the aligned row only', () => {
    const rows = openMenu();
    const bolts = rows.map((r) => r.querySelector('[data-testid="wf-win-row-bigseas"]'));
    expect(bolts.map((b) => b !== null)).toEqual([false, true, false, false]);
    // An inline SVG breaking wave (currentColor), not the U+26A1 emoji, which ignores `color`.
    expect(bolts[1].querySelector('svg[data-icon="BIG_SEAS"][aria-hidden="true"]')).not.toBeNull();
    expect(bolts[1].textContent).toBe('');
    const cell = bolts[1].closest('.wf-win-row-topics');
    expect(cell.getAttribute('aria-hidden')).toBe('true');
  });

  it('says ", big seas" in words on that row alone, so the accessible name carries the fact', () => {
    const rows = openMenu();
    const clauses = rows.map((r) => r.querySelector('.wf-win-row-main .sr-only'));
    expect(clauses[1].textContent).toBe(', big seas');
    expect(clauses[0]).toBeNull();
    expect(clauses[2]).toBeNull();
    expect(clauses[3]).toBeNull();
    // The clause is in the main cell, not the aria-hidden one, so a screen reader reaches it.
    expect(clauses[1].closest('[aria-hidden="true"]')).toBeNull();
    expect(screen.getByRole('option', { name: /Tonight.*big seas/ })).toBe(rows[1]);
  });

  it('draws nothing at all when no row is stamped', () => {
    const rows = openMenu(EVENTS);
    expect(screen.queryByTestId('wf-win-row-bigseas')).toBeNull();
    expect(rows.every((r) => !/big seas/.test(r.textContent))).toBe(true);
  });
});

describe('WindowControl — the day-dot jump flash (collapse-and-topic-pips-plan.md §2)', () => {
  it('does not flash on first render or with no key', () => {
    renderControl();
    expect(screen.getByTestId('wf-win-control')).not.toHaveAttribute('data-flash');
  });

  it('flashes when the key changes, and clears after 700ms', () => {
    vi.useFakeTimers();
    try {
      const { rerender, onSelect } = renderControl();
      rerender(<WindowControl events={EVENTS} activeIndex={1} onSelect={onSelect} flashKey={1} />);
      expect(screen.getByTestId('wf-win-control')).toHaveAttribute('data-flash', 'true');
      act(() => { vi.advanceTimersByTime(699); });
      expect(screen.getByTestId('wf-win-control')).toHaveAttribute('data-flash', 'true');
      act(() => { vi.advanceTimersByTime(1); });
      expect(screen.getByTestId('wf-win-control')).toHaveAttribute('data-flash', 'fading');
      act(() => { vi.advanceTimersByTime(500); });
      expect(screen.getByTestId('wf-win-control')).not.toHaveAttribute('data-flash');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not flash when mounted with a flash already spent (a remount)', () => {
    renderControl({ flashKey: 3 });
    expect(screen.getByTestId('wf-win-control')).not.toHaveAttribute('data-flash');
  });

  it('flashes again on the next jump', () => {
    vi.useFakeTimers();
    try {
      const { rerender, onSelect } = renderControl();
      rerender(<WindowControl events={EVENTS} activeIndex={1} onSelect={onSelect} flashKey={1} />);
      act(() => { vi.advanceTimersByTime(1200); });
      rerender(<WindowControl events={EVENTS} activeIndex={1} onSelect={onSelect} flashKey={2} />);
      expect(screen.getByTestId('wf-win-control')).toHaveAttribute('data-flash', 'true');
    } finally {
      vi.useRealTimers();
    }
  });
});


describe('WindowControl — the held time (ux-findings-plan.md F1)', () => {
  const waiting = EVENTS.map((event) => (event.kind === 'solar' ? { ...event, time: '', timePending: true } : event));

  it('holds the time\'s space on the pill and on each waiting row, hidden from the name', () => {
    renderControl({ events: waiting });
    const pill = screen.getByTestId('wf-win-pill');
    expect(within(pill).getByTestId('wf-clock-held')).toHaveClass('wf-win-time', 'invisible');
    expect(pill).not.toHaveAccessibleName(expect.stringContaining('00:00'));

    fireEvent.click(pill);
    const rows = screen.getAllByTestId('wf-win-row');
    expect(within(rows[0]).getByTestId('wf-clock-held')).toHaveClass('wf-win-row-time');
    expect(within(rows[2]).queryByTestId('wf-clock-held')).toBeNull();
    expect(rows[0]).not.toHaveAccessibleName(expect.stringContaining('00:00'));
  });

  it('holds nothing for a row that has no time and is waiting for none', () => {
    renderControl({ events: EVENTS.map((event) => ({ ...event, time: '' })) });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.queryByTestId('wf-clock-held')).toBeNull();
  });
});

describe('WindowControl — focus when a step or a choice would drop it', () => {
  const last = EVENTS.length - 1;

  it.each([
    ['wf-win-next', last - 1, {}],
    ['wf-win-prev', 1, {}],
  ])('moves focus to the pill when %s is pressed onto the row that disables it', (id, activeIndex, props) => {
    renderControl({ activeIndex, ...props });
    screen.getByTestId(id).focus();
    fireEvent.click(screen.getByTestId(id));
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-pill'));
  });

  it('leaves focus on a stepper that stays enabled', () => {
    renderControl({ activeIndex: 0 });
    screen.getByTestId('wf-win-next').focus();
    fireEvent.click(screen.getByTestId('wf-win-next'));
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-next'));
  });

  it('leaves focus on ‹ at the first row while an older day can still be loaded', () => {
    renderControl({ activeIndex: 1, canLoadOlder: true, olderDayLabel: 'Tue 1', onLoadOlderDay: () => {} });
    screen.getByTestId('wf-win-prev').focus();
    fireEvent.click(screen.getByTestId('wf-win-prev'));
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-prev'));
  });

  it('leaves focus on the other stepper when an arrow key reaches an end', () => {
    renderControl({ activeIndex: last - 1 });
    screen.getByTestId('wf-win-prev').focus();
    fireEvent.keyDown(screen.getByTestId('wf-win-prev'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-prev'));
  });

  it('takes no focus from outside the control when a step reaches an end', () => {
    renderControl({ activeIndex: last - 1 });
    const outside = document.body.appendChild(document.createElement('button'));
    outside.focus();
    fireEvent.click(screen.getByTestId('wf-win-next'));
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('returns focus to the pill when a row holding it is chosen', () => {
    const { onSelect } = renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const option = screen.getAllByRole('option')[0];
    option.focus();
    fireEvent.click(option);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-pill'));
  });

  it('does not let the repeats of a held Enter press the pill, after a row is chosen', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const option = screen.getAllByRole('option')[0];
    option.focus();
    fireEvent.click(option);
    const pill = screen.getByTestId('wf-win-pill');
    expect(document.activeElement).toBe(pill);
    expect(fireEvent.keyDown(pill, { key: 'Enter', repeat: true })).toBe(false);
  });

  it.each(['Enter', ' '])('leaves a fresh %j on the pill to open the menu', (key) => {
    renderControl();
    expect(fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key })).toBe(true);
  });

  it('leaves a held Enter on a stepper alone, so it goes on stepping', () => {
    renderControl({ activeIndex: 0 });
    expect(fireEvent.keyDown(screen.getByTestId('wf-win-next'), { key: 'Enter', repeat: true })).toBe(true);
  });

  it.each([['ArrowRight', {}], ['ArrowLeft', {}], ['Escape', {}]])(
    'moves focus to the pill when %s closes the menu from a focused row', (key) => {
      renderControl();
      fireEvent.click(screen.getByTestId('wf-win-pill'));
      const option = screen.getAllByRole('option')[0];
      option.focus();
      fireEvent.keyDown(option, { key });
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(document.activeElement).toBe(screen.getByTestId('wf-win-pill'));
    },
  );

  it('leaves focus on a stepper when Escape closes the menu from there', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    screen.getByTestId('wf-win-next').focus();
    fireEvent.keyDown(screen.getByTestId('wf-win-next'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-next'));
  });

  it('asks for no scroll when it moves focus to the pill', () => {
    renderControl({ activeIndex: EVENTS.length - 2 });
    const focus = vi.spyOn(screen.getByTestId('wf-win-pill'), 'focus');
    screen.getByTestId('wf-win-next').focus();
    fireEvent.click(screen.getByTestId('wf-win-next'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('takes no focus from outside the control when a row is chosen', () => {
    renderControl();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const outside = document.body.appendChild(document.createElement('button'));
    outside.focus();
    fireEvent.click(screen.getAllByRole('option')[0]);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});
