import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import {
  render, screen, fireEvent, within, cleanup, waitFor,
} from '@testing-library/react';
import { unratedRulesFor, setsVerdictHue } from './unratedStylesheet.js';
import MapPeekSheet, { OtherWindowValue, otherWindowNightName, MapPeekWindowsSection } from '../components/map/MapPeekSheet.jsx';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

// F4a: the ramp is theme-keyed; these tests pin the dark ramp, byte for byte as before.

/**
 * `components/map/MapPeekSheet.jsx` — map-mobile-sheet-plan.md §3 M2.
 *
 * <p>The sheet owns no toggle logic of its own (D-1: the open section is a value of `MapView`'s own
 * `openMapMenu`) — every case below drives it purely off the `section` prop, matching how `MapView`
 * actually uses it.
 */

describe('MapPeekSheet — collapsed/open height class', () => {
  it('carries no `wf-map-peek-open` class, and renders no body, while collapsed (section null)', () => {
    render(
      <MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} />,
    );
    const sheet = screen.getByTestId('wf-map-peek');
    expect(sheet.className).toContain('wf-map-peek');
    expect(sheet.className).not.toContain('wf-map-peek-open');
    expect(screen.queryByTestId('wf-map-peek-body')).not.toBeInTheDocument();
  });

  it('carries `wf-map-peek-open` and renders a body when a section is open', () => {
    render(
      <MapPeekSheet
        section="win"
        onPressWindows={() => {}}
        onPressLayers={() => {}}
        windowsBody={<div data-testid="win-body">windows</div>}
      />,
    );
    expect(screen.getByTestId('wf-map-peek').className).toContain('wf-map-peek-open');
    expect(screen.getByTestId('wf-map-peek-body')).toBeInTheDocument();
    expect(screen.getByTestId('win-body')).toBeInTheDocument();
  });
});

describe('MapPeekSheet — the Ask button and body (C2: four buttons, Ask third; the sheet derives nothing, it draws the mode it is told)', () => {
  const draw = (askMode, extra = {}) => render(
    <MapPeekSheet
      section={null}
      onPressWindows={() => {}}
      onPressLayers={() => {}}
      onPressTide={() => {}}
      tideVisible
      askMode={askMode}
      askButton={<button type="button" data-testid="wf-map-peek-btn-ask">ask</button>}
      ask={<div data-testid="ask-part">ask</div>}
      {...extra}
    />,
  );
  const rowKeys = () => [...document.querySelectorAll('.wf-map-peek-row > button')].map((b) => b.dataset.testid);

  it('with Ask off is the sheet before Ask existed: no Ask button or part even if handed in, the other buttons always', () => {
    draw('off');

    expect(screen.queryByTestId('ask-part')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-btn-ask')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek')).toHaveAttribute('data-ask', 'off');
    expect(rowKeys()).toEqual(['wf-map-peek-btn-win', 'wf-map-peek-btn-tide', 'wf-map-peek-btn-lay']);
  });

  it.each(['collapsed', 'section', 'expanded'])('%s: FOUR buttons — Other windows, Tide, Ask, Layers — in that order', (mode) => {
    draw(mode);

    expect(screen.getByTestId('wf-map-peek')).toHaveAttribute('data-ask', mode);
    expect(rowKeys()).toEqual([
      'wf-map-peek-btn-win', 'wf-map-peek-btn-tide', 'wf-map-peek-btn-ask', 'wf-map-peek-btn-lay',
    ]);
  });

  it('Ask sits between Tide and Layers even when Tide is withheld (three buttons: Other windows, Ask, Layers)', () => {
    draw('collapsed', { tideVisible: false });

    expect(rowKeys()).toEqual(['wf-map-peek-btn-win', 'wf-map-peek-btn-ask', 'wf-map-peek-btn-lay']);
  });

  // S7: today's `{ask}` sat above the row.
  it.each(['collapsed', 'section', 'expanded'])('%s: the Ask body is drawn BELOW the button row, not above it', (mode) => {
    draw(mode);

    const part = screen.getByTestId('ask-part');
    const row = document.querySelector('.wf-map-peek-row');
    expect(row.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('minimised: the one line REPLACES the whole button row (Ask included); only the Ask part is drawn', () => {
    draw('minimised');

    expect(screen.getByTestId('ask-part')).toBeInTheDocument();
    expect(document.querySelector('.wf-map-peek-row')).toBeNull();
    for (const id of ['win', 'tide', 'ask', 'lay']) {
      expect(screen.queryByTestId(`wf-map-peek-btn-${id}`)).not.toBeInTheDocument();
    }
  });

  it('defaults to off — every caller before F4 is the sheet it was', () => {
    render(<MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} />);

    expect(screen.getByTestId('wf-map-peek')).toHaveAttribute('data-ask', 'off');
  });

  it('another section open keeps its body and the open class (356px, the same with or without Ask)', () => {
    draw('section', { section: 'win', windowsBody: <div data-testid="win-body" /> });

    expect(screen.getByTestId('wf-map-peek').className).toContain('wf-map-peek-open');
    expect(screen.getByTestId('win-body')).toBeInTheDocument();
    expect(screen.getByTestId('ask-part')).toBeInTheDocument();
  });

  it('the Ask body comes before the open section\'s body, both under the row', () => {
    draw('section', { section: 'win', windowsBody: <div data-testid="win-body" /> });

    const part = screen.getByTestId('ask-part');
    const body = screen.getByTestId('wf-map-peek-body');
    expect(part.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

// S2: every peek button focuses itself on a press — Safari and iOS do not focus a button a pointer pressed, and
// an expanded Ask keeps the row, so a press unmounts the field that held focus.
describe('MapPeekSheet — every peek button takes focus on a press (S2)', () => {
  it.each([
    ['win', 'onPressWindows'], ['tide', 'onPressTide'], ['lay', 'onPressLayers'],
  ])('the %s button holds focus when its handler runs', (id, prop) => {
    let heldAtPress = null;
    const handlers = {
      onPressWindows: () => {}, onPressLayers: () => {}, onPressTide: () => {},
    };
    handlers[prop] = () => { heldAtPress = document.activeElement; };
    render(<MapPeekSheet section={null} tideVisible {...handlers} />);
    const button = screen.getByTestId(`wf-map-peek-btn-${id}`);
    expect(document.activeElement).toBe(document.body);

    fireEvent.click(button);

    expect(heldAtPress).toBe(button);
    expect(document.activeElement).toBe(button);
  });
});

describe('MapPeekSheet — switching from an expanded Ask to Tide (S2)', () => {
  it('a Tide press with the Ask field holding focus leaves focus on the Tide button, not <body>', () => {
    function Wrapper() {
      const [section, setSection] = React.useState(null);
      return (
        <MapPeekSheet
          section={section}
          askMode={section ? 'section' : 'expanded'}
          onPressWindows={() => {}}
          onPressLayers={() => {}}
          onPressTide={() => setSection('tide')}
          tideVisible
          ask={section ? <span /> : <input data-testid="field" />}
          tideBody={<div />}
        />
      );
    }
    render(<Wrapper />);
    screen.getByTestId('field').focus();

    fireEvent.click(screen.getByTestId('wf-map-peek-btn-tide'));

    expect(screen.queryByTestId('field')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-btn-tide'));
  });
});

describe('MapPeekSheet — focus is rescued when the minimised line takes the buttons (F4, C2)', () => {
  const doorRef = { current: null };
  const sheet = (askMode) => (
    <MapPeekSheet
      section={null}
      onPressWindows={() => {}}
      onPressLayers={() => {}}
      askMode={askMode}
      fallbackFocusRef={doorRef}
      ask={(
        <button type="button" data-testid="door" ref={(node) => { doorRef.current = node; }}>door</button>
      )}
    />
  );

  it('a focused peek button unmounting into minimised hands focus to the fallback (the door)', () => {
    const view = render(sheet('collapsed'));
    screen.getByTestId('wf-map-peek-btn-lay').focus();
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-btn-lay'));

    view.rerender(sheet('minimised'));

    expect(screen.queryByTestId('wf-map-peek-btn-lay')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('door'));
  });

  it('expanded KEEPS the buttons, so a focused button stays focused (nothing to rescue)', () => {
    const view = render(sheet('collapsed'));
    screen.getByTestId('wf-map-peek-btn-lay').focus();

    view.rerender(sheet('expanded'));

    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-btn-lay'));
  });

  it('does nothing when focus was not inside the row (the reader was somewhere else, or nowhere)', () => {
    const view = render(<div><button type="button" data-testid="elsewhere">x</button>{sheet('collapsed')}</div>);
    screen.getByTestId('elsewhere').focus();

    view.rerender(<div><button type="button" data-testid="elsewhere">x</button>{sheet('minimised')}</div>);

    expect(document.activeElement).toBe(screen.getByTestId('elsewhere'));
  });

  it('does nothing while the buttons stay (a re-render is not an unmount)', () => {
    const view = render(sheet('collapsed'));
    screen.getByTestId('wf-map-peek-btn-lay').focus();

    view.rerender(sheet('section'));

    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-btn-lay'));
  });

  it('with no fallback given, leaves focus alone rather than throwing', () => {
    const view = render(
      <MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} askMode="collapsed" ask={<span />} />,
    );
    screen.getByTestId('wf-map-peek-btn-lay').focus();

    expect(() => view.rerender(
      <MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} askMode="minimised" ask={<span />} />,
    )).not.toThrow();
  });
});

describe('MapPeekSheet — one body at a time', () => {
  it('renders ONLY the Windows body while section is "win", never the Layers body', () => {
    render(
      <MapPeekSheet
        section="win"
        onPressWindows={() => {}}
        onPressLayers={() => {}}
        windowsBody={<div data-testid="win-body" />}
        layersBody={<div data-testid="lay-body" />}
      />,
    );
    expect(screen.getByTestId('win-body')).toBeInTheDocument();
    expect(screen.queryByTestId('lay-body')).not.toBeInTheDocument();
  });

  it('renders ONLY the Layers body while section is "lay", never the Windows body', () => {
    render(
      <MapPeekSheet
        section="lay"
        onPressWindows={() => {}}
        onPressLayers={() => {}}
        windowsBody={<div data-testid="win-body" />}
        layersBody={<div data-testid="lay-body" />}
      />,
    );
    expect(screen.getByTestId('lay-body')).toBeInTheDocument();
    expect(screen.queryByTestId('win-body')).not.toBeInTheDocument();
  });
});

describe('MapPeekSheet — the peek row: presses, aria-expanded, the fixed key and its chevron', () => {
  it('the "Other windows" button reads "Other windows" when collapsed and calls onPressWindows on press', () => {
    const onPressWindows = vi.fn();
    render(<MapPeekSheet section={null} onPressWindows={onPressWindows} onPressLayers={() => {}} />);
    const btn = screen.getByTestId('wf-map-peek-btn-win');
    expect(btn.textContent).toContain('Other windows');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(onPressWindows).toHaveBeenCalledTimes(1);
  });

  it('⚠️ the key never swaps to a close word: it stays "Other windows" and the docked chevron turns while the section is open', () => {
    const { rerender } = render(<MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} />);
    expect(screen.getByTestId('wf-map-peek-btn-win').querySelector('svg.wf-chev')).toHaveClass('wf-chev--up');
    expect(screen.getByTestId('wf-map-peek-btn-win').querySelector('svg.wf-chev')).not.toHaveClass('wf-chev--open');
    rerender(<MapPeekSheet section="win" onPressWindows={() => {}} onPressLayers={() => {}} />);
    const btn = screen.getByTestId('wf-map-peek-btn-win');
    expect(btn.querySelector('svg.wf-chev')).toHaveClass('wf-chev--open');
    expect(btn.textContent).not.toContain('CLOSE');
    expect(btn.textContent).toContain('Other windows');
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(btn.className).toContain('wf-map-peek-btn-on');
  });

  it('the Layers button never swaps its own key text, and calls onPressLayers on press', () => {
    const onPressLayers = vi.fn();
    render(<MapPeekSheet section="win" onPressWindows={() => {}} onPressLayers={onPressLayers} />);
    const btn = screen.getByTestId('wf-map-peek-btn-lay');
    expect(btn.textContent).toContain('Layers');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(onPressLayers).toHaveBeenCalledTimes(1);
  });

  it('both peek buttons carry `aria-controls="wf-map-peek-body"` — the pill override points at the identical id', () => {
    render(<MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} />);
    expect(screen.getByTestId('wf-map-peek-btn-win')).toHaveAttribute('aria-controls', 'wf-map-peek-body');
    expect(screen.getByTestId('wf-map-peek-btn-lay')).toHaveAttribute('aria-controls', 'wf-map-peek-body');
  });

  it('attaches `layersButtonRef` to the Layers button — the Regions/Filters `BottomSheet` hosts\' restore target', () => {
    const ref = React.createRef();
    render(
      <MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} layersButtonRef={ref} />,
    );
    expect(ref.current).toBe(screen.getByTestId('wf-map-peek-btn-lay'));
  });

  it('⚠️ M2 task 2: renders NO Tide button at all when its gate is not passed — a released control must never open an empty panel', () => {
    render(<MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} />);
    // Exactly the peek row's two buttons, never a third, with neither `tideVisible` nor
    // `onPressTide` supplied — the default, withheld shape every caller starts from.
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByText(/tide/i)).not.toBeInTheDocument();
  });

  it('aria-expanded tracks the SAME pill through a real open → close cycle, not just two separate mounts', () => {
    const { rerender } = render(
      <MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} />,
    );
    const btn = screen.getByTestId('wf-map-peek-btn-win');
    expect(btn).toHaveAttribute('aria-expanded', 'false');

    rerender(<MapPeekSheet section="win" onPressWindows={() => {}} onPressLayers={() => {}} />);
    // Same DOM node re-queried, not a fresh render — `getByTestId` throws if it were replaced.
    expect(screen.getByTestId('wf-map-peek-btn-win')).toHaveAttribute('aria-expanded', 'true');

    rerender(<MapPeekSheet section={null} onPressWindows={() => {}} onPressLayers={() => {}} />);
    expect(screen.getByTestId('wf-map-peek-btn-win')).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('MapPeekSheet — the Tide button (map-mobile-sheet-plan.md §3 M3 task 4)', () => {
  it('is absent when `onPressTide` is given but `tideVisible` is false — the gate, not merely the handler, controls presence', () => {
    render(
      <MapPeekSheet
        section={null} onPressWindows={() => {}} onPressLayers={() => {}}
        onPressTide={() => {}} tideVisible={false}
      />,
    );
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
  });

  it('is absent when `tideVisible` is true but `onPressTide` is null — never a button with nothing to press', () => {
    render(
      <MapPeekSheet
        section={null} onPressWindows={() => {}} onPressLayers={() => {}}
        tideVisible
      />,
    );
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
  });

  it('renders with a FIXED key ("TIDE") that never swaps to CLOSE, even while its own section is open', () => {
    const onPressTide = vi.fn();
    const { rerender } = render(
      <MapPeekSheet
        section={null} onPressWindows={() => {}} onPressLayers={() => {}}
        onPressTide={onPressTide} tideVisible
        tideButtonContent="High"
      />,
    );
    const btn = screen.getByTestId('wf-map-peek-btn-tide');
    expect(btn.textContent).toContain('Tide');
    expect(btn.textContent).not.toContain('AT THIS LIGHT');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(btn).toHaveAttribute('aria-controls', 'wf-map-peek-body');
    fireEvent.click(btn);
    expect(onPressTide).toHaveBeenCalledTimes(1);

    rerender(
      <MapPeekSheet
        section="tide" onPressWindows={() => {}} onPressLayers={() => {}}
        onPressTide={onPressTide} tideVisible
        tideButtonContent="High"
      />,
    );
    const openBtn = screen.getByTestId('wf-map-peek-btn-tide');
    expect(openBtn.textContent).toContain('Tide');
    expect(openBtn.textContent).not.toContain('CLOSE');
    expect(openBtn).toHaveAttribute('aria-expanded', 'true');
    expect(openBtn.className).toContain('wf-map-peek-btn-on');
  });

  it('renders the tideButtonContent value line', () => {
    render(
      <MapPeekSheet
        section={null} onPressWindows={() => {}} onPressLayers={() => {}}
        onPressTide={() => {}} tideVisible
        tideButtonContent="Mid ↑ · 6 off"
      />,
    );
    expect(screen.getByTestId('wf-map-peek-btn-tide')).toHaveTextContent('Mid ↑ · 6 off');
  });

  it('the Tide body renders only while section is "tide", never alongside the Windows/Layers bodies', () => {
    render(
      <MapPeekSheet
        section="tide" onPressWindows={() => {}} onPressLayers={() => {}}
        onPressTide={() => {}} tideVisible
        tideBody={<div data-testid="tide-body" />}
        windowsBody={<div data-testid="win-body" />}
        layersBody={<div data-testid="lay-body" />}
      />,
    );
    expect(screen.getByTestId('tide-body')).toBeInTheDocument();
    expect(screen.queryByTestId('win-body')).not.toBeInTheDocument();
    expect(screen.queryByTestId('lay-body')).not.toBeInTheDocument();
  });

  it('§3 M5 task 3: carries no pulse class by default, and none when `tidePulse` is explicitly false', () => {
    render(
      <MapPeekSheet
        section={null} onPressWindows={() => {}} onPressLayers={() => {}}
        onPressTide={() => {}} tideVisible
      />,
    );
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).not.toContain('wf-map-peek-btn-pulse');
  });

  it('§3 M5 task 3: carries the pulse class when `tidePulse` is true', () => {
    render(
      <MapPeekSheet
        section={null} onPressWindows={() => {}} onPressLayers={() => {}}
        onPressTide={() => {}} tideVisible tidePulse
      />,
    );
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).toContain('wf-map-peek-btn-pulse');
  });

  // ⚠️ No `fireEvent.animationEnd` test of `onTidePulseEnd` here (§3 M5 task 3's clearing rule).
  // One was written and DID pass in isolation, but proved non-deterministically flaky the moment
  // any OTHER test file shares its vitest worker: a plain `<div onAnimationEnd>` canary reproduced
  // the same "handler never called, though the native event demonstrably reaches the node" failure
  // when paired with `MapLabels.test.jsx` or `MapViewMobilePeekSheet.test.jsx` (unrelated, already-
  // merged files) — repeat runs of the IDENTICAL file combination passed sometimes and failed
  // others, so this is a pre-existing jsdom/React "animationend" cross-file delegation quirk in
  // this suite, not a defect in `onAnimationEnd={onTidePulseEnd}` above (which a source read
  // confirms is wired correctly, and which the OTHER Tide-button pulse tests already exercise
  // structurally — the class appears/disappears exactly on `tidePulse`; only the LIVE DOM EVENT
  // dispatch is what breaks). Kept out rather than shipped flaky.
  it('attaches `tideButtonRef` to the Tide button and `windowsButtonRef` to the Other windows button', () => {
    const tideButtonRef = React.createRef();
    const windowsButtonRef = React.createRef();
    render(
      <MapPeekSheet
        section={null} onPressWindows={() => {}} onPressLayers={() => {}}
        onPressTide={() => {}} tideVisible
        tideButtonRef={tideButtonRef} windowsButtonRef={windowsButtonRef}
      />,
    );
    expect(tideButtonRef.current).toBe(screen.getByTestId('wf-map-peek-btn-tide'));
    expect(windowsButtonRef.current).toBe(screen.getByTestId('wf-map-peek-btn-win'));
  });
});

describe('the "Other windows" caption', () => {
  it('prints a night\'s name in its place and keeps "Other windows" spoken', () => {
    render(<MapPeekSheet otherWindowName="Aurora Tonight" otherWindowContent={<b>Standout</b>} />);
    const button = screen.getByTestId('wf-map-peek-btn-win');

    expect(within(button).getByText('Other windows')).toHaveClass('sr-only');
    expect(within(button).getByText('Aurora Tonight')).toHaveClass('wf-map-peek-k-night');
    expect(button).toHaveAccessibleName(/^Other windows ?Aurora Tonight ?Standout$/);
  });

  it('prints "Other windows" with no night name', () => {
    render(<MapPeekSheet />);

    expect(within(screen.getByTestId('wf-map-peek-btn-win')).getByText('Other windows')).not.toHaveClass('sr-only');
  });
});

describe('OtherWindowValue', () => {
  it('renders an em-dash placeholder when there is no other window', () => {
    render(<OtherWindowValue row={null} />);
    expect(screen.getByTestId('wf-map-peek-other-empty')).toBeInTheDocument();
  });

  it('a solar row renders `{day} {AM|PM}` plus the verdict word, coloured by tier', () => {
    render(
      <OtherWindowValue
        row={{
          kind: 'solar', eventType: 'SUNRISE', dayLabel: 'Tomorrow', label: 'Tomorrow sunrise',
        }}
        verdict={{ tier: 'MAYBE' }}
      />,
    );
    const verdict = screen.getByTestId('wf-map-peek-other-verdict');
    expect(screen.getByText(/Tomorrow AM/)).toBeInTheDocument();
    expect(verdict).toHaveAttribute('data-tier', 'MAYBE');
  });

  it('an UNRATED window draws "Too few" in the flex-none "Other windows" cell and SPEAKS "Too few rated" (U2, F4)', () => {
    // The full word took the room the day label needs and crushed it to 12px at 320px; the cell is
    // `flex: none` ("the verdict never cuts") so the word has to be the short one.
    render(
      <OtherWindowValue
        row={{
          kind: 'solar', eventType: 'SUNSET', dayLabel: 'Friday', label: 'Friday sunset',
        }}
        verdict={{ tier: 'UNRATED' }}
      />,
    );
    const word = screen.getByTestId('wf-map-peek-other-verdict');
    expect(word).toHaveAttribute('data-tier', 'UNRATED');
    expect(within(word).getByTestId('wf-vw-short')).toHaveTextContent(/^Too few$/);
    expect(within(word).getByTestId('wf-vw-short')).toHaveAttribute('aria-hidden', 'true');
    expect(within(word).getByTestId('wf-vw-full')).toHaveClass('sr-only');
    expect(within(word).getByTestId('wf-vw-full')).toHaveTextContent(/^Too few rated$/);
  });

  it('leaves a rated "Other windows" word as bare text', () => {
    render(
      <OtherWindowValue
        row={{ kind: 'solar', eventType: 'SUNSET', dayLabel: 'Friday', label: 'Friday sunset' }}
        verdict={{ tier: 'WORTH_IT' }}
      />,
    );
    expect(screen.getByTestId('wf-map-peek-other-verdict').children).toHaveLength(0);
  });

  it('⚠️ gives both peek verdict words an explicit SECONDARY ink for UNRATED, and no verdict hue (F4, F7)', () => {
    // With no arm the word fell through to the sheet's primary ink (14.45:1) — brighter than any
    // verdict word. The component tests above assert only `data-tier`; this reads the rules the
    // browser will actually apply to an element carrying it.
    ['.wf-map-peek-v-verdict', '.wf-map-peek-wr-verdict'].forEach((cls) => {
      const rules = unratedRulesFor(cls);
      expect(rules, cls).toHaveLength(1);
      expect(rules[0].selector).toBe(`${cls}[data-tier="UNRATED"]`);
      expect(rules[0].body).toBe('color: var(--color-ink-2);');
      expect(setsVerdictHue(rules[0].body)).toBe(false);
    });
  });

  it('a night row with no verdict renders the licensed best figure as the word of its own rating', () => {
    render(
      <OtherWindowValue
        row={{
          kind: 'astro', eventType: 'ASTRO', dayLabel: 'Friday', label: 'Friday night', scored: true, bestRating: 4,
        }}
        verdict={null}
      />,
    );
    expect(screen.getByTestId('wf-map-peek-other-best')).toHaveTextContent(`best ${VERDICT_WORDS.WORTH_IT}`);
    expect(screen.queryByTestId('wf-map-peek-other-verdict')).not.toBeInTheDocument();
  });

  it.each([
    ['ASTRO', 'astro', 'Astro'], ['AURORA', 'aur', 'Aurora'],
  ])('a rated %s night is named by the button, so the value is the mark and word, "best" spoken only', (eventType, kind, word) => {
    const row = { kind, eventType, dayLabel: 'Tonight', label: 'Tonight', scored: true, bestRating: 4 };
    const { container } = render(<OtherWindowValue row={row} />);

    expect(otherWindowNightName(row)).toBe(`${word} Tonight`);
    expect(container.querySelector('.wf-map-peek-v-day')).toBeNull();
    const best = screen.getByTestId('wf-map-peek-other-best');
    expect(best).toHaveTextContent(`best ${VERDICT_WORDS.WORTH_IT}`);
    expect(within(best).getByText('best')).toHaveClass('sr-only');
  });

  it('leaves "Other windows" as the caption for a solar row, an unscored night and no row', () => {
    expect(otherWindowNightName({ kind: 'solar', eventType: 'SUNSET', dayLabel: 'Friday' })).toBeNull();
    expect(otherWindowNightName({ kind: 'aur', eventType: 'AURORA', dayLabel: 'Friday', scored: false })).toBeNull();
    expect(otherWindowNightName({ kind: 'astro', eventType: 'ASTRO', dayLabel: 'Friday', scored: true })).toBeNull();
    expect(otherWindowNightName(null)).toBeNull();
  });

  it('an unscored night row renders no verdict/star clause at all — no AM/PM either', () => {
    render(
      <OtherWindowValue
        row={{ kind: 'aur', eventType: 'AURORA', dayLabel: 'Saturday', label: 'Saturday night', scored: false }}
      />,
    );
    expect(screen.queryByTestId('wf-map-peek-other-best')).not.toBeInTheDocument();
    expect(screen.getByText('Aurora Saturday')).toBeInTheDocument();
    expect(screen.queryByText(/AM|PM/)).not.toBeInTheDocument();
  });
});

describe('MapPeekWindowsSection', () => {
  const ROWS = [
    {
      id: 'a', kind: 'solar', eventType: 'SUNSET', dayLabel: 'Tonight', label: 'Tonight sunset', time: '20:14',
    },
    {
      id: 'b', kind: 'astro', dayLabel: 'Tonight', label: 'Tonight, astro', time: '22:00', scored: true, bestRating: 3,
    },
  ];
  const VERDICTS = new Map([['a', { tier: 'WORTH_IT' }]]);

  it('renders the served-derived heading, never a fixed string', () => {
    render(
      <MapPeekWindowsSection heading="Tonight, or tomorrow?" rows={ROWS} verdicts={VERDICTS} onSelect={() => {}} />,
    );
    expect(screen.getByTestId('wf-map-peek-windows')).toHaveTextContent('Tonight, or tomorrow?');
  });

  it('a solar row shows its verdict word; a night row shows the licensed best-of-night figure', () => {
    render(<MapPeekWindowsSection heading="H" rows={ROWS} verdicts={VERDICTS} onSelect={() => {}} />);
    const rows = screen.getAllByTestId('wf-map-peek-win-row');
    expect(rows[0]).toHaveTextContent(VERDICT_WORDS.WORTH_IT);
    expect(screen.getByTestId('wf-map-peek-wr-best-of-night')).toHaveTextContent(`best ${VERDICT_WORDS.MAYBE}`);
  });

  it('a solar row whose verdict is UNRATED reads "Too few rated", not the weather call it replaced (U2)', () => {
    render(
      <MapPeekWindowsSection
        heading="H" rows={[ROWS[0]]} verdicts={new Map([['a', { tier: 'UNRATED' }]])} onSelect={() => {}}
      />,
    );
    const row = screen.getByTestId('wf-map-peek-win-row');
    expect(row).toHaveTextContent('Too few rated');
    expect(row.textContent).not.toMatch(new RegExp(`${VERDICT_WORDS.WORTH_IT}|${VERDICT_WORDS.MAYBE}|${VERDICT_WORDS.STAND_DOWN}`));
  });

  it('marks an aurora row green and an astro row in the ordinary colour', () => {
    const rows = [
      { id: 'au', kind: 'aur', eventType: 'AURORA', dayLabel: 'Tonight', label: 'Tonight, aurora', time: '22:00', scored: true, bestRating: 4 },
      { id: 'as', kind: 'astro', eventType: 'ASTRO', dayLabel: 'Tonight', label: 'Tonight, astro', time: '22:00', scored: true, bestRating: 4 },
    ];
    render(<MapPeekWindowsSection heading="H" rows={rows} verdicts={new Map()} onSelect={() => {}} />);
    const mark = (i) => screen.getAllByTestId('wf-map-peek-wr-best-of-night')[i].querySelector('.wf-rmark[data-mark]');
    expect(mark(0)).toHaveAttribute('data-night', 'aurora');
    expect(mark(1)).not.toHaveAttribute('data-night');
  });

  it('tapping a row calls onSelect with that row — the sheet itself decides whether to stay open', () => {
    const onSelect = vi.fn();
    render(<MapPeekWindowsSection heading="H" rows={ROWS} verdicts={VERDICTS} onSelect={onSelect} />);
    fireEvent.click(screen.getAllByTestId('wf-map-peek-win-row')[0]);
    expect(onSelect).toHaveBeenCalledWith(ROWS[0]);
  });

  it('the active row carries `aria-selected` and the `.on` class', () => {
    render(
      <MapPeekWindowsSection
        heading="H" rows={ROWS} verdicts={VERDICTS} activeId="b" onSelect={() => {}}
      />,
    );
    const rows = screen.getAllByTestId('wf-map-peek-win-row');
    expect(rows[1]).toHaveAttribute('aria-selected', 'true');
    expect(rows[1].className).toContain(' on');
    expect(rows[0]).toHaveAttribute('aria-selected', 'false');
    // The negative too — a review found this test asserted only the positive, which would still
    // pass if the `.on` class leaked onto every row rather than just the active one.
    expect(rows[0].className).not.toContain(' on');
  });

  it('the drilldown row (§1 #13, §4 #4) is the LAST row, and calls onOpenDrilldown — withheld entirely when null', () => {
    const { rerender } = render(
      <MapPeekWindowsSection heading="H" rows={ROWS} verdicts={VERDICTS} onSelect={() => {}} onOpenDrilldown={null} />,
    );
    expect(screen.queryByTestId('wf-map-peek-drilldown')).not.toBeInTheDocument();

    const onOpenDrilldown = vi.fn();
    rerender(
      <MapPeekWindowsSection heading="H" rows={ROWS} verdicts={VERDICTS} onSelect={() => {}} onOpenDrilldown={onOpenDrilldown} />,
    );
    const drilldown = screen.getByTestId('wf-map-peek-drilldown');
    expect(drilldown).toHaveTextContent('This window, region by region');
    fireEvent.click(drilldown);
    expect(onOpenDrilldown).toHaveBeenCalledTimes(1);
  });
});

/**
 * The EARLIER group on the phone sheet (outcome-rating-plan.md §2 #2, §3 O3b step 4): the same header,
 * Load row and past sub-headers as the dropdown, with `Past` where a verdict would be.
 */
describe('MapPeekWindowsSection — the EARLIER group', () => {
  const pastRow = (date, eventType, dayLabel, time) => ({
    id: `solar:${date}:${eventType}`,
    kind: 'solar',
    eventType,
    date,
    past: true,
    served: false,
    scored: false,
    dayLabel,
    label: `${dayLabel} ${eventType.toLowerCase()}`,
    time,
  });
  const LIVE = {
    id: 'solar:2026-10-16:SUNSET', kind: 'solar', eventType: 'SUNSET', date: '2026-10-16', dayLabel: 'Today', label: 'Today sunset', time: '17:42',
  };
  const ROWS = [
    pastRow('2026-10-15', 'SUNRISE', 'Yesterday', '07:20'),
    pastRow('2026-10-15', 'SUNSET', 'Yesterday', '17:44'),
    pastRow('2026-10-16', 'SUNRISE', 'Today', '07:22'),
    LIVE,
  ];
  const VERDICTS = new Map([[LIVE.id, { tier: 'WORTH_IT' }]]);
  const renderSection = (props = {}) => render(
    <MapPeekWindowsSection
      heading="H"
      rows={ROWS}
      verdicts={VERDICTS}
      onSelect={() => {}}
      canLoadOlder
      olderDayLabel="Wed 14"
      onLoadOlderDay={() => {}}
      {...props}
    />,
  );

  it('draws the EARLIER header with its hint, then the Load row, above the list', () => {
    renderSection();
    const header = screen.getByTestId('wf-map-peek-earlier');
    expect(header).toHaveTextContent('Earlier');
    expect(header).toHaveTextContent('rate how it went');
    const load = screen.getByTestId('wf-map-peek-load');
    expect(header.compareDocumentPosition(load) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(load.compareDocumentPosition(screen.getByRole('listbox')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('listbox')).not.toContainElement(load);
  });

  it('names what the Load row fetches, in its accessible name', () => {
    renderSection();
    expect(screen.getByRole('button', {
      name: 'Load Wed 14 or press ‹ past the oldest window · fetches Wed 14',
    })).toBe(screen.getByTestId('wf-map-peek-load'));
  });

  it('presses through to the caller once', () => {
    const onLoadOlderDay = vi.fn();
    renderSection({ onLoadOlderDay });
    fireEvent.click(screen.getByTestId('wf-map-peek-load'));
    expect(onLoadOlderDay).toHaveBeenCalledTimes(1);
  });

  it('disables the Load row while a day is loading', () => {
    const onLoadOlderDay = vi.fn();
    renderSection({ onLoadOlderDay, olderDayLoadingLabel: 'Wed 14' });
    const load = screen.getByTestId('wf-map-peek-load');
    expect(load).toBeDisabled();
    fireEvent.click(load);
    expect(onLoadOlderDay).not.toHaveBeenCalled();
  });

  it('withholds the Load row at T-4 (and with no loader), keeping the header over the past rows', () => {
    renderSection({ canLoadOlder: false });
    expect(screen.queryByTestId('wf-map-peek-load')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek-earlier')).toBeInTheDocument();
    cleanup();
    renderSection({ onLoadOlderDay: null });
    expect(screen.queryByTestId('wf-map-peek-load')).not.toBeInTheDocument();
  });

  it('draws the empty older day as a quiet line above the Load row, outside the listbox, not a button', () => {
    renderSection({ emptyOlderDayLabel: 'Thu 15' });
    const line = screen.getByTestId('wf-map-peek-none');
    expect(line).toHaveTextContent('No stored forecast for Thu 15');
    expect(line).toHaveClass('wf-map-peek-none');
    expect(line.tagName).toBe('DIV');
    expect(screen.queryByRole('button', { name: /No stored forecast/ })).not.toBeInTheDocument();
    expect(screen.getByRole('listbox')).not.toContainElement(line);
    const load = screen.getByTestId('wf-map-peek-load');
    expect(screen.getByTestId('wf-map-peek-earlier').compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
    expect(line.compareDocumentPosition(load) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(load).toHaveTextContent('Load Wed 14');
  });

  it('keeps the empty day\'s line at the T-4 floor, with the header over it and no Load row', () => {
    renderSection({ rows: [LIVE], canLoadOlder: false, emptyOlderDayLabel: 'Thu 15' });
    expect(screen.getByTestId('wf-map-peek-earlier')).toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek-none')).toHaveTextContent('No stored forecast for Thu 15');
    expect(screen.queryByTestId('wf-map-peek-load')).not.toBeInTheDocument();
  });

  it('draws no line when the day had rows, and does not announce (the window control owns the one status)', () => {
    renderSection();
    expect(screen.queryByTestId('wf-map-peek-none')).not.toBeInTheDocument();
    cleanup();
    renderSection({ emptyOlderDayLabel: 'Thu 15' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('draws no header and no sub-header when there is nothing past and nothing to fetch', () => {
    renderSection({ rows: [LIVE], canLoadOlder: false });
    expect(screen.queryByTestId('wf-map-peek-earlier')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-sub')).not.toBeInTheDocument();
  });

  it('holds the time\'s space on a waiting row, past or ahead, hidden from its name', () => {
    renderSection({ rows: ROWS.map((r) => ({ ...r, time: '', timePending: true })) });
    expect(screen.getAllByTestId('wf-clock-held')).toHaveLength(ROWS.length);
    screen.getAllByTestId('wf-clock-held').forEach((held) => expect(held).toHaveAttribute('aria-hidden', 'true'));
  });

  it('sub-heads each past day and puts PAST where a verdict would be, sunrise first', () => {
    renderSection();
    expect(screen.getAllByTestId('wf-map-peek-sub').map((el) => el.textContent)).toEqual(['Yesterday', 'Today']);
    const rows = screen.getAllByTestId('wf-map-peek-win-row');
    expect(rows.map((r) => r.getAttribute('data-ev-id'))).toEqual(ROWS.map((r) => r.id));
    expect(rows[0]).toHaveAttribute('data-past', 'true');
    expect(within(rows[0]).getByTestId('wf-map-peek-wr-past')).toHaveTextContent('Past');
    expect(rows[0].textContent).not.toMatch(new RegExp(`${VERDICT_WORDS.WORTH_IT}|${VERDICT_WORDS.MAYBE}|${VERDICT_WORDS.STAND_DOWN}|—`));
    // The served row beside them keeps its verdict and no tag.
    expect(rows[3]).toHaveTextContent(VERDICT_WORDS.WORTH_IT);
    expect(within(rows[3]).queryByTestId('wf-map-peek-wr-past')).not.toBeInTheDocument();
  });

  it('keeps the day in words for a screen reader on a past row (the sub-header is outside the option)', () => {
    renderSection();
    expect(screen.getAllByRole('option')[0]).toHaveAccessibleName(/Sunrise\s*Yesterday\s*07:20\s*Past/);
  });

  it('selects a past row like any other', () => {
    const onSelect = vi.fn();
    renderSection({ onSelect });
    fireEvent.click(screen.getAllByTestId('wf-map-peek-win-row')[1]);
    expect(onSelect).toHaveBeenCalledWith(ROWS[1]);
  });

  describe('the reader\'s rated count (outcome-rating-plan.md §2 #6, O4b)', () => {
    const COUNTS = new Map([[ROWS[0].id, 3], [ROWS[1].id, 0]]);

    it('prints "{n} rated" in star gold and "Not rated" for a zero, where PAST was', () => {
      renderSection({ ratedCounts: COUNTS });
      const rows = screen.getAllByTestId('wf-map-peek-win-row');
      expect(within(rows[0]).getByTestId('wf-win-rated')).toHaveTextContent('3 rated');
      expect(within(rows[1]).getByTestId('wf-win-notrated')).toHaveTextContent('Not rated');
      expect(within(rows[0]).queryByTestId('wf-map-peek-wr-past')).not.toBeInTheDocument();
    });

    it('keeps the PAST tag on a row the counts do not know — never a false "Not rated"', () => {
      renderSection({ ratedCounts: COUNTS });
      const unknown = screen.getAllByTestId('wf-map-peek-win-row')[2];
      expect(within(unknown).getByTestId('wf-map-peek-wr-past')).toHaveTextContent('Past');
      expect(within(unknown).queryByTestId('wf-win-notrated')).not.toBeInTheDocument();
      expect(within(unknown).queryByTestId('wf-win-rated')).not.toBeInTheDocument();
    });

    it('with no counts at all (a rewind) every past row keeps its PAST tag', () => {
      renderSection({ ratedCounts: null });
      expect(screen.getAllByTestId('wf-map-peek-wr-past')).toHaveLength(3);
      expect(screen.queryByTestId('wf-win-notrated')).not.toBeInTheDocument();
    });

    it('puts the count in the option\'s accessible name, after the day in words', () => {
      renderSection({ ratedCounts: COUNTS });
      expect(screen.getAllByRole('option')[0]).toHaveAccessibleName(/Sunrise\s*Yesterday\s*07:20\s*3 rated/);
    });

    it('draws no count on the served row beside them', () => {
      renderSection({ ratedCounts: new Map([[LIVE.id, 4]]) });
      const live = screen.getAllByTestId('wf-map-peek-win-row')[3];
      expect(within(live).queryByTestId('wf-win-rated')).not.toBeInTheDocument();
      expect(live).toHaveTextContent(VERDICT_WORDS.WORTH_IT);
    });
  });
});

describe('MapPeekSheet — Ask switched off while focus is on it', () => {
  const sheet = (askMode, windowsRef) => (
    <MapPeekSheet
      section={null}
      onPressWindows={() => {}}
      onPressLayers={() => {}}
      windowsButtonRef={windowsRef}
      fallbackFocusRef={windowsRef}
      askMode={askMode}
      askButton={askMode === 'off' ? null : <button type="button" className="wf-map-peek-btn-ask">ask</button>}
      ask={askMode === 'off' ? null : <div className="wf-map-peek-ask"><input data-testid="ask-input" /></div>}
    />
  );

  it.each([
    ['the field', () => screen.getByTestId('ask-input')],
    ['the Ask button', () => screen.getByText('ask')],
  ])('with focus on %s, hands it to the Other windows button', async (_, target) => {
    const windowsRef = { current: null };
    const { rerender } = render(sheet('expanded', windowsRef));
    target().focus();

    rerender(sheet('off', windowsRef));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-btn-win')));
  });

  it('takes nothing from a reader whose focus is elsewhere', () => {
    const windowsRef = { current: null };
    const { rerender } = render(<><button type="button">other</button>{sheet('expanded', windowsRef)}</>);
    screen.getByText('other').focus();

    rerender(<><button type="button">other</button>{sheet('off', windowsRef)}</>);

    expect(document.activeElement).toBe(screen.getByText('other'));
  });
});
