/**
 * `MapToolbar` in isolation (Fell F5f, design D7): the four buttons in order, the List button's absent / enabled /
 * greyed states, and the Tide button (a toggle for a reader with the curve, the worded upsell's door for a Lite
 * reader). The MapView suites pin the real mounts and the one `openMapMenu`.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../components/map/RegionsJump.jsx', () => ({
  default: (p) => <div data-testid="stub-regions" data-x={p.x} />,
}));
vi.mock('../components/map/FiltersPopover.jsx', () => ({
  default: (p) => <div data-testid="stub-filters" data-y={p.y} />,
}));
vi.mock('../components/map/TideUpsell.jsx', () => ({
  default: (p) => <div data-testid="stub-upsell" id={p.id} />,
}));
vi.mock('../components/map/MapTideStrip.jsx', async (importOriginal) => ({
  ...(await importOriginal()),
  default: (p) => (
    <div data-testid="stub-strip" data-collapsed={String(p.collapsed)}>
      <button type="button" data-testid="stub-strip-toggle" onClick={p.onToggleCollapse}>close</button>
    </div>
  ),
}));

import MapToolbar from '../components/map/MapToolbar.jsx';

function tideProps(over = {}) {
  return {
    model: { visible: true },
    tide: { state: 'HIGH' },
    locked: false,
    open: false,
    onToggle: vi.fn(),
    onClose: vi.fn(),
    onSelectEv: vi.fn(),
    mapPaneRef: { current: null },
    onHeightChange: vi.fn(),
    upsell: {
      open: false, id: 'tide-upsell', rootRef: { current: null }, openerRef: { current: null },
      onOpen: vi.fn(), onTeaserGone: vi.fn(), onClose: vi.fn(), onFocusAway: vi.fn(),
    },
    ...over,
  };
}

function renderToolbar({ list = {}, tide = {} } = {}) {
  const props = {
    regionsJumpProps: { x: 'rj' },
    filtersPopoverProps: { y: 'fp' },
    list: { offered: true, reason: null, onPress: vi.fn(), ...list },
    tide: tideProps(tide),
  };
  const view = render(<MapToolbar {...props} />);
  return { ...view, props };
}

describe('MapToolbar', () => {
  it('draws Regions, List, Tide and Filters in that order, in a labelled group', () => {
    renderToolbar();
    const bar = screen.getByTestId('wf-map-toolbar');
    expect(bar).toHaveAttribute('role', 'group');
    expect(bar).toHaveAccessibleName('Map tools');
    const kids = Array.from(bar.children).map((c) => c.dataset.testid);
    expect(kids).toEqual(['stub-regions', 'map-list-button', 'map-tide-button', 'stub-filters']);
    expect(screen.getByTestId('stub-regions').dataset.x).toBe('rj');
    expect(screen.getByTestId('stub-filters').dataset.y).toBe('fp');
    expect(screen.getByRole('button', { name: /List/ })).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('draws no List button without a shell to open it', () => {
    renderToolbar({ list: { offered: false } });
    expect(screen.queryByTestId('map-list-button')).toBeNull();
    expect(screen.queryByTestId('map-list-why')).toBeNull();
  });

  it('presses the handler when the list can open', () => {
    const { props } = renderToolbar();
    const btn = screen.getByTestId('map-list-button');
    expect(btn).not.toHaveAttribute('aria-disabled');
    expect(btn).not.toHaveAttribute('aria-describedby');
    expect(btn).not.toHaveAttribute('title');
    fireEvent.click(btn);
    expect(props.list.onPress).toHaveBeenCalledTimes(1);
  });

  it('greys the List button with the reason said, and does not press', () => {
    const { props } = renderToolbar({ list: { reason: 'A past window has no spot list' } });
    const btn = screen.getByTestId('map-list-button');
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    expect(btn).toHaveAttribute('aria-describedby', 'wf-map-list-why');
    expect(btn).toHaveAttribute('title', 'A past window has no spot list');
    const why = screen.getByTestId('map-list-why');
    expect(why).toHaveClass('sr-only');
    expect(why).toHaveTextContent('A past window has no spot list');
    fireEvent.click(btn);
    expect(props.list.onPress).not.toHaveBeenCalled();
  });

  describe('Tide, for a reader with the curve', () => {
    it('is a collapsed toggle that shows no strip until pressed', () => {
      const { props } = renderToolbar();
      const btn = screen.getByTestId('map-tide-button');
      expect(btn).toHaveAttribute('aria-expanded', 'false');
      expect(btn).not.toHaveAttribute('aria-haspopup');
      expect(screen.queryByTestId('stub-strip')).toBeNull();
      fireEvent.click(btn);
      expect(props.tide.onToggle).toHaveBeenCalledTimes(1);
      expect(props.tide.upsell.onOpen).not.toHaveBeenCalled();
    });

    it('open: aria-expanded, and the existing strip in its open form under the toolbar', () => {
      renderToolbar({ tide: { open: true } });
      const btn = screen.getByTestId('map-tide-button');
      expect(btn).toHaveAttribute('aria-expanded', 'true');
      expect(btn).toHaveAttribute('aria-controls', 'wf-map-tide-panel');
      expect(screen.getByTestId('wf-map-tide-panel')).toContainElement(screen.getByTestId('stub-strip'));
    });

    it('the open strip is drawn straight after the Tide button, before Filters, in DOM order', () => {
      renderToolbar({ tide: { open: true } });
      const kids = Array.from(screen.getByTestId('wf-map-toolbar').children).map((c) => c.dataset.testid);
      expect(kids.indexOf('wf-map-tide-panel')).toBe(kids.indexOf('map-tide-button') + 1);
      expect(kids.indexOf('wf-map-tide-panel')).toBeLessThan(kids.indexOf('stub-filters'));
    });

    it("the strip's own chevron closes it and focus returns to the button", () => {
      const { props } = renderToolbar({ tide: { open: true } });
      fireEvent.click(screen.getByTestId('stub-strip-toggle'));
      expect(props.tide.onClose).toHaveBeenCalled();
      expect(screen.getByTestId('map-tide-button')).toHaveFocus();
    });

    it('is not drawn where the strip would not be (no coast in view, or no served tide)', () => {
      renderToolbar({ tide: { model: { visible: false } } });
      expect(screen.queryByTestId('map-tide-button')).toBeNull();
      renderToolbar({ tide: { tide: null } });
      expect(screen.queryAllByTestId('map-tide-button')).toHaveLength(0);
    });

    it('closes an open strip whose button went away', () => {
      const { rerender, props } = renderToolbar({ tide: { open: true } });
      expect(props.tide.onClose).not.toHaveBeenCalled();
      rerender(<MapToolbar {...props} tide={{ ...props.tide, model: { visible: false } }} />);
      expect(props.tide.onClose).toHaveBeenCalled();
      expect(screen.queryByTestId('stub-strip')).toBeNull();
    });
  });

  describe('Tide, for a Lite reader', () => {
    it("is the upsell's door: it opens the worded popover, never the strip", () => {
      const { props } = renderToolbar({ tide: { locked: true, open: true } });
      const btn = screen.getByTestId('map-tide-button');
      expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
      expect(btn).toHaveAttribute('data-tide-door');
      expect(screen.getByTestId('map-tide-pro')).toHaveTextContent('Pro');
      expect(screen.queryByTestId('stub-strip')).toBeNull();
      fireEvent.click(btn);
      expect(props.tide.upsell.onOpen).toHaveBeenCalledWith(btn);
      expect(props.tide.onToggle).not.toHaveBeenCalled();
    });

    it('open upsell: aria-expanded and aria-controls point at the popover, drawn under the toolbar', () => {
      renderToolbar({ tide: { locked: true, upsell: { ...tideProps().upsell, open: true, id: 'wf-tide-upsell-1' } } });
      const btn = screen.getByTestId('map-tide-button');
      expect(btn).toHaveAttribute('aria-expanded', 'true');
      expect(btn).toHaveAttribute('aria-controls', 'wf-tide-upsell-1');
      expect(screen.getByTestId('stub-upsell')).toHaveAttribute('id', 'wf-tide-upsell-1');
    });

    it('tells the owner when the teaser goes away, so an upsell anchored to it closes', () => {
      const { rerender, props } = renderToolbar({ tide: { locked: true } });
      expect(props.tide.upsell.onTeaserGone).not.toHaveBeenCalled();
      rerender(<MapToolbar {...props} tide={{ ...props.tide, model: { visible: false } }} />);
      expect(props.tide.upsell.onTeaserGone).toHaveBeenCalledTimes(1);
    });
  });
});
