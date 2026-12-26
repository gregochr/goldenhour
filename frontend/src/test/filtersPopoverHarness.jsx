/**
 * Shared set-up for the `FiltersPopover` pins (frontend-debt-plan.md V3): the props the app sends, a stateful host that
 * answers each control the way `MapView` does, and a reader of what is drawn. Import it first: it registers the guide
 * and viewport mocks, and {@link viewport} picks the phone or the desktop.
 */
import { useState } from 'react';
import { beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import FiltersPopover from '../components/map/FiltersPopover.jsx';
import { MAP_FILTER_CHIPS } from '../utils/mapViewConstants.js';

const hoisted = vi.hoisted(() => ({ isMobile: false }));
export const viewport = hoisted;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => hoisted.isMobile }));
vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
beforeEach(() => { viewport.isMobile = false; });

/** What `buildFiltersPopoverProps` sends a Pro reader with a home, nothing narrowed, the panel open. */
export function appProps(overrides = {}) {
  return {
    open: true,
    onOpenChange: vi.fn(),
    minStars: 3,
    onSelectMinStars: vi.fn(),
    activeTypeFilters: new Set(),
    onToggleType: vi.fn(),
    subjectChips: MAP_FILTER_CHIPS,
    seasonalFeatures: [],
    role: 'PRO_USER',
    driveTimeFilter: 0,
    driveLocked: false,
    driveUnmeasured: false,
    onSelectDriveTime: vi.fn(),
    darkSkyFilter: false,
    onToggleDarkSky: vi.fn(),
    darkSkyThreshold: 4,
    hasHome: true,
    heatArea: true,
    onSelectScope: vi.fn(),
    areaLabel: undefined,
    picksScope: null,
    isAuroraMode: false,
    isAstroMode: false,
    showAdminRow: false,
    showStandDown: false,
    onToggleStandDown: vi.fn(),
    hasStandDown: true,
    showUnrated: false,
    onToggleUnrated: vi.fn(),
    hasUnrated: true,
    activeCount: 0,
    doorLens: null,
    filteredCount: 11,
    scopeCount: 42,
    onClearAll: vi.fn(),
    ...overrides,
  };
}

/**
 * The popover with its open flag, its counts and its door line held as `MapView` holds them: Clear drops the line and
 * one from the count, Clear all drops both. `calls` records every callback in order with what it was given.
 */
export function Host({ calls, initial = {}, clearAllLeaves = 0 }) {
  const [state, setState] = useState(() => ({ open: true, activeCount: 1, doorText: null, ...initial }));
  const record = (name, ...args) => calls.push([name, ...args]);
  const { doorText, open, activeCount, ...rest } = state;
  const props = appProps({
    ...rest,
    open,
    activeCount,
    onOpenChange: (next) => { record('onOpenChange', next); setState((s) => ({ ...s, open: next })); },
    onClearAll: (...args) => {
      record('onClearAll', ...args);
      setState((s) => ({ ...s, activeCount: clearAllLeaves, doorText: null }));
    },
    doorLens: doorText === null ? null : {
      text: doorText,
      onClear: (...args) => {
        record('doorClear', ...args);
        setState((s) => ({ ...s, doorText: null, activeCount: s.activeCount - 1 }));
      },
    },
  });
  return <FiltersPopover {...props} />;
}

const ATTRS = [
  'data-testid', 'type', 'role', 'aria-label', 'aria-pressed', 'aria-hidden', 'aria-expanded', 'aria-haspopup',
  'aria-controls', 'title', 'disabled', 'style', 'aria-live', 'id',
];

function outlineOf(node, depth, lines) {
  const attrs = ATTRS.filter((name) => node.hasAttribute(name))
    .map((name) => `${name}=${node.getAttribute(name)}`);
  const own = [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.nodeValue);
  const cls = node.getAttribute('class');
  const parts = [`${'  '.repeat(depth)}${node.tagName.toLowerCase()}${cls ? `.${cls.replace(/ /g, '.')}` : ''}`];
  if (attrs.length) parts.push(`[${attrs.join(' ')}]`);
  if (own.length) parts.push(JSON.stringify(own));
  lines.push(parts.join(' '));
  // An svg's paths are the caret's own, not this component's.
  if (node.tagName.toLowerCase() !== 'svg') [...node.children].forEach((child) => outlineOf(child, depth + 1, lines));
  return lines;
}

/** One line per element under the named node: tag, classes, the attributes read by people or tests, own text. */
export function outline(testId) {
  return outlineOf(screen.getByTestId(testId), 0, []);
}

/** Each row of the panel, as the list of its buttons: `id|text|pressed|disabled|on`. */
export function rows() {
  return [...screen.getByTestId('wf-filters-panel').children].map((row) => ({
    row: row.querySelector('.wf-filters-key')?.textContent ?? row.className,
    buttons: [...row.querySelectorAll('button')].map((button) => [
      button.dataset.testid ?? button.getAttribute('aria-label'),
      button.textContent,
      button.getAttribute('aria-pressed') ?? '-',
      button.disabled ? 'disabled' : 'enabled',
      button.classList.contains('on') ? 'on' : 'off',
    ].join('|')),
  }));
}
