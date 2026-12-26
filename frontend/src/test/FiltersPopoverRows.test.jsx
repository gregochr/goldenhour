/**
 * What `FiltersPopover` draws and what each control calls, pinned row by row (frontend-debt-plan.md V3) before the file
 * was cut into pieces: each role, each state the app sends, and which nodes are kept across a change.
 */
import { appProps, outline, rows, viewport } from './filtersPopoverHarness.jsx';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FiltersPopover, { DRIVE_TIME_TIERS } from '../components/map/FiltersPopover.jsx';
import { mockOpenGuide } from './guideContextMock.js';

beforeEach(() => mockOpenGuide.mockClear());

const popover = (overrides) => <FiltersPopover {...appProps(overrides)} />;
const show = (overrides) => render(popover(overrides));
const row = (name) => rows().find((entry) => entry.row === name)?.buttons;
const press = (testId) => fireEvent.click(screen.getByTestId(testId));

/** The Admin panel with every row the app can draw at once. */
const EVERY_ROW = [
  `div.wf-filters [data-testid=wf-filters]`,
  `  button.wf-filters-chip.active [data-testid=wf-filters-chip type=button aria-expanded=true aria-haspopup=dialog aria-controls=wf-filters-panel] ["Filters"," "]`,
  `    span.wf-filters-badge [data-testid=wf-filters-badge] ["2"]`,
  `    svg.wf-caret [aria-hidden=true]`,
  `  div.wf-filters-panel [data-testid=wf-filters-panel role=dialog aria-label=Map filters id=wf-filters-panel]`,
  `    div.wf-filters-row.wf-filters-door [data-testid=wf-filters-door-lens]`,
  `      span.wf-filters-key ["From the Plan"]`,
  `      span.tabular-nums [data-testid=wf-filters-door-lens-text] ["Showing 4 spots"]`,
  `      button.wf-filters-clear [data-testid=wf-filters-door-lens-clear type=button] ["Clear"]`,
  `    div.wf-filters-row`,
  `      span.wf-filters-key ["Minimum rating"]`,
  `      div.wf-seg [role=group aria-label=Minimum rating]`,
  `        button.wf-seg-btn [data-testid=star-filter-1 type=button aria-pressed=false title=Show 1★ and above] ["1","★","+"]`,
  `          span.wf-filters-dot [aria-hidden=true style=width: 8px; height: 8px; background-color: rgb(43, 58, 75);]`,
  `        button.wf-seg-btn [data-testid=star-filter-2 type=button aria-pressed=false title=Show 2★ and above] ["2","★","+"]`,
  `          span.wf-filters-dot [aria-hidden=true style=width: 8px; height: 8px; background-color: rgb(51, 71, 92);]`,
  `        button.wf-seg-btn.on [data-testid=star-filter-3 type=button aria-pressed=true title=Show 3★ and above] ["3","★","+"]`,
  `          span.wf-filters-dot [aria-hidden=true style=width: 8px; height: 8px; background-color: rgb(196, 136, 58);]`,
  `        button.wf-seg-btn.on [data-testid=star-filter-4 type=button aria-pressed=true title=Show 4★ and above] ["4","★","+"]`,
  `          span.wf-filters-dot [aria-hidden=true style=width: 8px; height: 8px; background-color: rgb(255, 165, 68);]`,
  `        button.wf-seg-btn.on [data-testid=star-filter-5 type=button aria-pressed=true title=Show 5★ and above] ["5","★"]`,
  `          span.wf-filters-dot [aria-hidden=true style=width: 8px; height: 8px; background-color: rgb(255, 210, 122);]`,
  `      div.wf-filters-admin-row`,
  `        span.wf-filters-admin-tag ["Admin"]`,
  `        button.wf-filters-chip-btn [data-testid=star-filter-standdown type=button title=Show stand-down locations] ["— stand-down"]`,
  `          span.wf-legend-swatch.wf-legend-swatch-standdown [aria-hidden=true]`,
  `        button.wf-filters-chip-btn [data-testid=star-filter-unrated type=button title=Toggle locations with no evaluation] ["? unknown"]`,
  `          span.wf-filters-dot [aria-hidden=true style=width: 8px; height: 8px; background-color: transparent; border: 1px dashed var(--color-ink-3);]`,
  `    div.wf-filters-row`,
  `      span.wf-filters-key ["Subject"]`,
  `      div.wf-filters-chips`,
  `        button.wf-filters-chip-btn [data-testid=location-type-filter-LANDSCAPE type=button] [" ","Landscape"]`,
  `          span [aria-hidden=true] ["🏔️"]`,
  `        button.wf-filters-chip-btn [data-testid=location-type-filter-WILDLIFE type=button] [" ","Wildlife"]`,
  `          span [aria-hidden=true] ["🐾"]`,
  `        button.wf-filters-chip-btn [data-testid=location-type-filter-SEASCAPE type=button] [" ","Seascape"]`,
  `          span [aria-hidden=true] ["🌊"]`,
  `        button.wf-filters-chip-btn [data-testid=location-type-filter-WOODLAND type=button] [" ","Woodland"]`,
  `          span [aria-hidden=true] ["🌳"]`,
  `        button.wf-filters-chip-btn [data-testid=location-type-filter-WATERFALL type=button] [" ","Waterfall"]`,
  `          span [aria-hidden=true] ["💦"]`,
  `        button.wf-filters-chip-btn [data-testid=location-type-filter-BLUEBELL type=button] ["🌸 Bluebell"]`,
  `    div.wf-filters-row`,
  `      span.wf-filters-key ["Drive time"]`,
  `      div.wf-seg [data-testid=drive-time-filter-group role=group aria-label=Maximum drive time]`,
  `        button.wf-seg-btn.on [data-testid=drive-time-filter-0 type=button aria-pressed=true] ["Any"]`,
  `        button.wf-seg-btn [data-testid=drive-time-filter-45 type=button aria-pressed=false] ["45 min"]`,
  `        button.wf-seg-btn [data-testid=drive-time-filter-90 type=button aria-pressed=false] ["1h 30"]`,
  `        button.wf-seg-btn [data-testid=drive-time-filter-150 type=button aria-pressed=false] ["2h 30"]`,
  `    div.wf-filters-row`,
  `      span.wf-filters-key ["Sky"]`,
  `      div.wf-filters-chips`,
  `        button.wf-filters-chip-btn.wf-filters-chip-btn--dark [data-testid=dark-sky-filter-toggle type=button title=Show only locations with a light pollution rating of 4 or lower — suitable for aurora, astrophotography, and stargazing.] ["🔭 Dark sky only"]`,
  `        span.relative.inline-flex.items-center.`,
  `          button.relative.inline-flex.items-center.justify-center.w-4.h-4.rounded-full.text-kicker.leading-none.font-bold.border.border-current.transition-opacity.cursor-pointer.before:content-[''].before:absolute.before:-inset-1.max-[639px]:before:-inset-y-[15px].opacity-50.hover:opacity-80 [data-testid=infotip-trigger type=button aria-label=More info] ["i"]`,
  `    div.wf-filters-row [data-testid=wf-filters-picks-scope]`,
  `      span.wf-filters-key ["Scope"]`,
  `      div.wf-seg [role=group aria-label=Map area]`,
  `        button.wf-seg-btn.on [data-testid=wf-filters-scope-picks type=button aria-pressed=true] ["Your sub-regions"]`,
  `        button.wf-seg-btn [data-testid=wf-filters-scope-everywhere type=button aria-pressed=false] ["Everywhere"]`,
  `    div.wf-filters-row`,
  `      span.wf-filters-key ["Scope"]`,
  `      div.wf-seg [role=group aria-label=Map area]`,
  `        button.wf-seg-btn.on [data-testid=wf-filters-scope-home type=button aria-pressed=true] ["My area"]`,
  `          span [aria-hidden=true] ["◎ "]`,
  `        button.wf-seg-btn [data-testid=wf-filters-scope-all type=button aria-pressed=false] ["Everywhere"]`,
  `    div.wf-filters-foot`,
  `      span [" of ","42"," shown"]`,
  `        b ["11"]`,
  `      button.wf-filters-clear [data-testid=clear-all-filters type=button] ["Clear all"]`,
  `      button.wf-guide-link [data-testid=guide-link type=button aria-label=How the map filters work title=How the map filters work]`,
  `        span [aria-hidden=true] ["?"]`,
];

const everyRow = () => ({
  role: 'ADMIN',
  showAdminRow: true,
  seasonalFeatures: ['BLUEBELL'],
  activeCount: 2,
  picksScope: { view: 'picks', onSelect: vi.fn() },
  doorLens: { text: 'Showing 4 spots', onClear: vi.fn() },
});

describe('FiltersPopover — every row, as drawn', () => {
  it('draws the desktop panel element for element', () => {
    show(everyRow());

    expect(outline('wf-filters')).toEqual(EVERY_ROW);
  });

  it('draws the same rows inside the phone sheet, and only the wrapper differs', () => {
    viewport.isMobile = true;
    show(everyRow());

    const sheetRows = outline('wf-filters-panel').slice(1);
    const panelStart = EVERY_ROW.findIndex((line) => line.includes('data-testid=wf-filters-panel role=dialog'));
    expect(sheetRows).toEqual(EVERY_ROW.slice(panelStart + 1).map((line) => line.slice(2)));
    expect(outline('wf-filters-panel')[0]).toBe(
      'div.wf-filters-sheet [data-testid=wf-filters-panel id=wf-filters-panel]',
    );
    expect(screen.getByRole('dialog', { name: 'Map filters' })).not.toHaveAttribute('aria-modal');
  });

  it('keeps the chip as the only child of the root while closed, on either width', () => {
    for (const phone of [false, true]) {
      viewport.isMobile = phone;
      const { unmount } = show({ open: false });
      expect(screen.getByTestId('wf-filters').children).toHaveLength(1);
      expect(screen.queryByTestId('wf-filters-panel')).toBeNull();
      unmount();
    }
  });

  it('draws no chip while the chip is hidden, and the panel all the same', () => {
    show({ chipHidden: true });

    expect(screen.queryByTestId('wf-filters-chip')).toBeNull();
    expect(screen.getByTestId('wf-filters').children).toHaveLength(1);
    expect(screen.getByTestId('wf-filters-panel')).toBeInTheDocument();
  });

  it('announces nothing: no live region or status anywhere in the root or the sheet', () => {
    for (const phone of [false, true]) {
      viewport.isMobile = phone;
      const { unmount } = show(everyRow());
      expect(document.querySelectorAll('[aria-live], [role="status"], [role="alert"]')).toHaveLength(0);
      unmount();
    }
  });
});

describe('FiltersPopover — rows by role and state', () => {
  it.each([
    ['LITE_USER', { driveLocked: true }],
    ['PRO_USER', {}],
    ['ADMIN', { showAdminRow: true }],
  ])('draws %s its own buttons', (role, extra) => {
    show({ role, seasonalFeatures: ['BLUEBELL'], ...extra });
    const lite = role === 'LITE_USER';
    const admin = role === 'ADMIN';

    expect(row('Drive time').filter((b) => b.startsWith('drive-time'))).toEqual(DRIVE_TIME_TIERS.map(([value, label]) =>
      `drive-time-filter-${value}|${label}|${value === 0}|${lite ? 'disabled' : 'enabled'}|${value === 0 ? 'on' : 'off'}`));
    expect(row('Subject').find((b) => b.startsWith('location-type-filter-BLUEBELL'))).toBe(`location-type-filter-BLUEBELL|🌸 Bluebell|-|${lite ? 'disabled' : 'enabled'}|off`);
    expect(screen.queryByTestId('star-filter-standdown') !== null).toBe(admin);
    expect(screen.queryByTestId('drive-time-filter-upsell')?.textContent).toBe(lite ? 'Pro' : undefined);
    expect(screen.queryByTestId('guide-why-bluebell') !== null).toBe(lite);
    expect(screen.queryByTestId('guide-why-drive') !== null).toBe(lite);
  });

  it('draws a Lite reader the locked drive time: the segment greyed beside its Pro pill, the guide line under it', () => {
    show({ role: 'LITE_USER', driveLocked: true });
    const group = screen.getByTestId('drive-time-filter-group');

    expect(group.className).toBe('wf-seg wf-lens-locked');
    expect(group.parentElement.className).toBe('wf-lens-controls');
    expect(group.nextElementSibling).toHaveAttribute('data-testid', 'drive-time-filter-upsell');
    expect(group.nextElementSibling.className).toBe('wf-lens-pro');
    expect(group.parentElement.parentElement.className).toBe('wf-filters-drive-lock');
    expect(group.parentElement.nextElementSibling).toBe(screen.getByTestId('guide-why-drive'));
    expect(screen.queryByTestId('drive-time-filter-unmeasured')).toBeNull();
  });

  it('draws unmeasured drives as disabled tiers with the hint under them, no pill and no guide line', () => {
    show({ driveUnmeasured: true, driveTimeFilter: 45 });
    const hint = screen.getByTestId('drive-time-filter-unmeasured');

    expect(hint).toHaveTextContent('No drive times yet: set your home in Settings');
    expect(hint.className).toBe('wf-filters-hint');
    expect(hint.previousElementSibling).toBe(screen.getByTestId('drive-time-filter-group'));
    expect(hint.parentElement.className).toBe('wf-filters-drive-lock');
    expect(row('Drive time').map((b) => b.split('|').slice(2).join('|'))).toEqual([
      'false|disabled|off', 'true|disabled|on', 'false|disabled|off', 'false|disabled|off',
    ]);
    expect(screen.queryByTestId('drive-time-filter-upsell')).toBeNull();
    expect(screen.queryByTestId('guide-why-drive')).toBeNull();
  });

  it('puts an open reader\'s drive segment straight under the row\'s label, with no wrapper', () => {
    show({});

    expect(screen.getByTestId('drive-time-filter-group').parentElement.className).toBe('wf-filters-row');
    expect(screen.getByTestId('drive-time-filter-group').className).toBe('wf-seg');
  });

  it.each([1, 2, 3, 4, 5])('presses every star from %i up', (min) => {
    show({ minStars: min });

    expect(row('Minimum rating').map((b) => b.split('|').slice(2).join('|'))).toEqual(
      [1, 2, 3, 4, 5].map((s) => (s >= min ? 'true|enabled|on' : 'false|enabled|off')),
    );
  });

  it.each([
    [false, false, 'Show stand-down locations', 'wf-filters-chip-btn', true],
    [true, false, 'Hide stand-down locations', 'wf-filters-chip-btn on', true],
    [false, true, 'No stand-down locations in view', 'wf-filters-chip-btn disabled', false],
    [true, true, 'No stand-down locations in view', 'wf-filters-chip-btn on disabled', false],
  ])('stand-down on=%s empty=%s', (on, empty, title, cls, enabled) => {
    show({ role: 'ADMIN', showAdminRow: true, showStandDown: on, hasStandDown: !empty });
    const button = screen.getByTestId('star-filter-standdown');

    expect(button).toHaveAttribute('title', title);
    expect(button.className).toBe(cls);
    expect(button.disabled).toBe(!enabled);
  });

  it.each([
    [false, false, 'Toggle locations with no evaluation', 'wf-filters-chip-btn'],
    [true, false, 'Toggle locations with no evaluation', 'wf-filters-chip-btn on'],
    [false, true, 'No unknown-state locations in view', 'wf-filters-chip-btn disabled'],
    [true, true, 'No unknown-state locations in view', 'wf-filters-chip-btn on disabled'],
  ])('unknown on=%s empty=%s', (on, empty, title, cls) => {
    show({ role: 'ADMIN', showAdminRow: true, showUnrated: on, hasUnrated: !empty });
    const button = screen.getByTestId('star-filter-unrated');

    expect(button).toHaveAttribute('title', title);
    expect(button.className).toBe(cls);
    expect(button.disabled).toBe(empty);
  });

  it('marks a chosen subject, Bluebell and dark sky on', () => {
    show({ seasonalFeatures: ['BLUEBELL'], activeTypeFilters: new Set(['SEASCAPE', 'BLUEBELL']), darkSkyFilter: true });

    expect(row('Subject').filter((b) => b.endsWith('|on')).map((b) => b.split('|')[0])).toEqual([
      'location-type-filter-SEASCAPE', 'location-type-filter-BLUEBELL',
    ]);
    expect(screen.getByTestId('dark-sky-filter-toggle').className).toBe(
      'wf-filters-chip-btn wf-filters-chip-btn--dark on',
    );
  });

  it('keeps a locked Bluebell chip off and marked disabled even when the type is active', () => {
    show({ role: 'LITE_USER', seasonalFeatures: ['BLUEBELL'], activeTypeFilters: new Set(['BLUEBELL']) });

    expect(screen.getByTestId('location-type-filter-BLUEBELL').className).toBe('wf-filters-chip-btn on disabled');
  });

  it.each([['aurora', { isAuroraMode: true }], ['astro', { isAstroMode: true }]])(
    'drops Subject and Sky on an %s night and keeps the other rows', (_name, mode) => {
      show({ ...mode, seasonalFeatures: ['BLUEBELL'], role: 'LITE_USER', driveLocked: true });

      expect(rows().map((r) => r.row)).toEqual(['Minimum rating', 'Drive time', 'Scope', 'wf-filters-foot']);
    },
  );

  it('draws the rows in the app\'s order, with no home and no picks', () => {
    show({ hasHome: false });

    expect(rows().map((r) => r.row)).toEqual(['Minimum rating', 'Subject', 'Drive time', 'Sky', 'wf-filters-foot']);
  });

  it('shows the Admin line in the dark-sky note to an Admin only', () => {
    for (const [role, admin] of [['ADMIN', true], ['PRO_USER', false], ['LITE_USER', false]]) {
      const { unmount } = show({ role, darkSkyThreshold: 3 });
      press('infotip-trigger');
      const tip = screen.getByTestId('infotip-popover');
      expect(tip.textContent).toBe(
        'Shows locations with a light pollution rating of 3 or lower — suitable for aurora, astrophotography, and stargazing.'
        + (admin ? '\n\nRun 🌌 Refresh Light Pollution in Location Management to populate ratings.' : ''),
      );
      unmount();
    }
  });

  it.each([['picks', 'true', 'false'], ['all', 'false', 'true'], [null, 'false', 'false']])(
    'presses the picks segment for view %s', (view, picks, everywhere) => {
      show({ picksScope: { view, onSelect: vi.fn() } });

      expect(screen.getByTestId('wf-filters-scope-picks')).toHaveAttribute('aria-pressed', picks);
      expect(screen.getByTestId('wf-filters-scope-everywhere')).toHaveAttribute('aria-pressed', everywhere);
      expect(screen.getByTestId('wf-filters-scope-picks').className).toBe(picks === 'true' ? 'wf-seg-btn on' : 'wf-seg-btn');
      expect(screen.getByTestId('wf-filters-scope-everywhere').className).toBe(
        everywhere === 'true' ? 'wf-seg-btn on' : 'wf-seg-btn',
      );
    },
  );

  it.each([[true, 'wf-seg-btn on', 'wf-seg-btn'], [false, 'wf-seg-btn', 'wf-seg-btn on']])(
    'marks the home scope %s', (area, home, all) => {
      show({ heatArea: area, areaLabel: 'Around Keswick' });

      expect(screen.getByTestId('wf-filters-scope-home').textContent).toBe('◎ Around Keswick');
      expect(screen.getByTestId('wf-filters-scope-home').className).toBe(home);
      expect(screen.getByTestId('wf-filters-scope-all').className).toBe(all);
      expect(screen.getByTestId('wf-filters-scope-all')).toHaveAttribute('aria-pressed', String(!area));
    },
  );

  it.each([[0, null], [1, '1'], [12, '12']])('names the chip with a count of %i', (count, badge) => {
    show({ activeCount: count });

    expect(screen.getByRole('button', { name: badge ? `Filters ${badge}` : 'Filters' }))
      .toBe(screen.getByTestId('wf-filters-chip'));
    expect(screen.getByTestId('wf-filters-chip').className).toBe(count ? 'wf-filters-chip active' : 'wf-filters-chip');
    expect(screen.queryByTestId('clear-all-filters') !== null).toBe(count > 0);
  });
});

describe('FiltersPopover — what each control calls', () => {
  it.each([false, true])('calls each with what the app expects (phone %s)', (phone) => {
    viewport.isMobile = phone;
    const onSelect = vi.fn();
    const onClear = vi.fn();
    const props = appProps({
      ...everyRow(), picksScope: { view: 'all', onSelect }, doorLens: { text: 'x', onClear },
    });
    render(<FiltersPopover {...props} />);

    [1, 5].forEach((star) => press(`star-filter-${star}`));
    press('star-filter-standdown');
    press('star-filter-unrated');
    press('location-type-filter-WOODLAND');
    press('location-type-filter-BLUEBELL');
    [0, 150].forEach((value) => press(`drive-time-filter-${value}`));
    press('dark-sky-filter-toggle');
    press('wf-filters-scope-picks');
    press('wf-filters-scope-everywhere');
    press('wf-filters-scope-home');
    press('wf-filters-scope-all');
    press('wf-filters-door-lens-clear');
    press('clear-all-filters');

    expect(props.onSelectMinStars.mock.calls).toEqual([[1], [5]]);
    expect(props.onToggleStandDown).toHaveBeenCalledTimes(1);
    expect(props.onToggleUnrated).toHaveBeenCalledTimes(1);
    expect(props.onToggleType.mock.calls).toEqual([['WOODLAND'], ['BLUEBELL']]);
    expect(props.onSelectDriveTime.mock.calls).toEqual([[0], [150]]);
    expect(props.onToggleDarkSky).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls).toEqual([['picks'], ['all']]);
    expect(props.onSelectScope.mock.calls).toEqual([[true], [false]]);
    expect(onClear.mock.calls).toEqual([[]]);
    expect(props.onClearAll.mock.calls).toEqual([[]]);
    expect(props.onOpenChange).not.toHaveBeenCalled();
  });

  it('reads the door line and the callbacks given at the press, not those it was first drawn with', () => {
    const first = appProps({ activeCount: 1, doorLens: { text: 'a', onClear: vi.fn() } });
    const second = appProps({ activeCount: 1, doorLens: { text: 'b', onClear: vi.fn() } });
    const { rerender } = render(<FiltersPopover {...first} />);
    rerender(<FiltersPopover {...second} />);

    press('wf-filters-door-lens-clear');
    press('clear-all-filters');

    expect(first.doorLens.onClear).not.toHaveBeenCalled();
    expect(first.onClearAll).not.toHaveBeenCalled();
    expect(second.doorLens.onClear).toHaveBeenCalledTimes(1);
    expect(second.onClearAll).toHaveBeenCalledTimes(1);
  });

  it('calls the door line\'s own Clear on the door line, as its method', () => {
    const lens = {
      text: 'a',
      seen: null,
      onClear() { this.seen = this.text; },
    };
    show({ doorLens: lens });

    press('wf-filters-door-lens-clear');

    expect(lens.seen).toBe('a');
  });

  it('calls a locked Bluebell chip nothing, however it is pressed', () => {
    const props = appProps({ role: 'LITE_USER', seasonalFeatures: ['BLUEBELL'] });
    render(<FiltersPopover {...props} />);

    press('location-type-filter-BLUEBELL');

    expect(props.onToggleType).not.toHaveBeenCalled();
  });
});

describe('FiltersPopover — the nodes that survive a change', () => {
  const snapshot = () => ['star-filter-3', 'drive-time-filter-45', 'dark-sky-filter-toggle', 'wf-filters-scope-all',
    'clear-all-filters', 'wf-filters-chip', 'wf-filters-panel', 'location-type-filter-LANDSCAPE']
    .map((id) => screen.getByTestId(id));

  it.each([false, true])('keeps every node through a change of values (phone %s)', (phone) => {
    viewport.isMobile = phone;
    const { rerender } = render(popover({ activeCount: 1 }));
    const before = snapshot();

    rerender(popover({
      activeCount: 3, minStars: 5, driveTimeFilter: 90, darkSkyFilter: true, heatArea: false, filteredCount: 2,
    }));

    snapshot().forEach((node, i) => expect(node).toBe(before[i]));
  });

  it('keeps the scope rows\' nodes when a picks row and a door line arrive above them', () => {
    const { rerender } = render(popover({ activeCount: 1 }));
    const before = snapshot();

    rerender(popover({
      activeCount: 1,
      picksScope: { view: null, onSelect: vi.fn() },
      doorLens: { text: 'x', onClear: vi.fn() },
      showAdminRow: true,
      seasonalFeatures: ['BLUEBELL'],
    }));

    snapshot().forEach((node, i) => expect(node).toBe(before[i]));
  });

  it('keeps the segment\'s group node when the lock arrives, the row\'s second child being a div either way', () => {
    const { rerender } = render(popover({}));
    const group = screen.getByTestId('drive-time-filter-group');

    rerender(popover({ driveLocked: true }));

    expect(screen.getByTestId('wf-filters-panel').querySelector('.wf-filters-drive-lock')).toBe(group);
  });

  it('keeps the chip when the count arrives and goes', () => {
    const { rerender } = render(popover({ activeCount: 0 }));
    const chip = screen.getByTestId('wf-filters-chip');

    rerender(popover({ activeCount: 2 }));
    rerender(popover({ activeCount: 0 }));

    expect(screen.getByTestId('wf-filters-chip')).toBe(chip);
  });

  it('keeps the root, and draws a new panel, across a width change', () => {
    const { rerender } = render(popover({}));
    const root = screen.getByTestId('wf-filters');
    const panel = screen.getByTestId('wf-filters-panel');

    viewport.isMobile = true;
    rerender(popover({}));

    expect(screen.getByTestId('wf-filters')).toBe(root);
    expect(screen.getByTestId('wf-filters-panel')).not.toBe(panel);
  });
});
