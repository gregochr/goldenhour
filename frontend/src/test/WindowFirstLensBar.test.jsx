import React, { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import WindowFirstLensBar from '../components/WindowFirstLensBar.jsx';
import useRatingLens from '../hooks/useRatingLens.js';
import useReachLens from '../hooks/useReachLens.js';
import { PLAN_REACH_KEY } from '../utils/reachLens.js';
import { PLAN_RATING_KEY } from '../utils/ratingLens.js';
import { mockOpenGuide } from './guideContextMock.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const TUESDAY = '2026-08-04';
const SATURDAY = '2026-08-08';

/**
 * The production pairing, minus the briefing.
 *
 * <p>Not a harness invented for the test: the provider calls both hooks and the shell renders their
 * values into this bar, and the two are the bar's only state props. Rendering them together is
 * therefore the real consumer relationship — what is left out is the briefing fetch, which the bar
 * reads nothing from.
 *
 * <p><b>What no test in this file can see is the phone layout.</b> `vite.config.js` sets
 * `css: false` and `setup.js`'s `matchMedia` stub answers a fixed `{ matches: false }` — so
 * `useIsMobile` is always false here, the captions are always the desktop ones, and no `@media`
 * rule is evaluated at all. The stacking, the 40px touch targets and the verdict line's own row are
 * browser-measured. What IS asserted below is the hook the phone branch hangs off, by mocking that
 * stub — the class or attribute, per `frontend-test-standards.md:189-191`.
 */
function Lens({
  todayStr = TUESDAY, locked = false, originBase = null, verdict = null,
}) {
  const lens = useReachLens(todayStr, locked);
  const ratingLens = useRatingLens();
  // The shell owns the phone's popover state; the test holds it the same way.
  const [popover, setPopover] = useState(null);
  return (
    <>
      <button type="button" data-testid="outside">outside</button>
      <WindowFirstLensBar
        lens={lens}
        ratingLens={ratingLens}
        originBase={originBase}
        verdict={verdict}
        popover={popover}
        onPopoverChange={setPopover}
      />
    </>
  );
}

const tiers = () => within(screen.getByTestId('window-first-lens-tiers')).getAllByRole('button');
const pressed = () => tiers().filter((b) => b.getAttribute('aria-pressed') === 'true')
  .map((b) => b.textContent);
/**
 * The phone branch, reached the only way jsdom allows.
 *
 * <p>`setup.js:40` names this as the sanctioned route — "a test needing the mobile branch mocks the
 * hook itself, as the MapView suites already do". It buys exactly the JS half: which caption string
 * is rendered and which readout variant. The CSS half — the stacking, the 40px targets, the verdict
 * line's own row — is evaluated by no test in this repository and is browser-measured instead.
 */
const asPhone = () => vi.stubGlobal('matchMedia', (query) => ({
  matches: query === '(max-width: 639px)',
  media: query,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent() { return false; },
}));

const floors = () => within(screen.getByTestId('window-first-lens-floors')).getAllByRole('button');
const flooredOn = () => floors().filter((b) => b.getAttribute('aria-pressed') === 'true')
  .map((b) => b.textContent);

describe('WindowFirstLensBar — the control', () => {
  beforeEach(() => localStorage.clear());

  it('draws all four tiers, in the order the design does', () => {
    render(<Lens />);
    expect(tiers().map((b) => b.textContent)).toEqual(['45 min', '1h 30min', '2h 30min', 'Any']);
  });

  it('starts on the weekday default with exactly one tier pressed', () => {
    render(<Lens todayStr={TUESDAY} />);
    expect(pressed()).toEqual(['45 min']);
  });

  it('starts on the weekend default at the weekend', () => {
    render(<Lens todayStr={SATURDAY} />);
    expect(pressed()).toEqual(['2h 30min']);
  });

  it('moves the pressed state when a tier is chosen', () => {
    render(<Lens todayStr={TUESDAY} />);
    fireEvent.click(screen.getByRole('button', { name: '1h 30min' }));
    expect(pressed()).toEqual(['1h 30min']);
  });

  it('marks the chosen tier for a sighted user too, not only for aria', () => {
    // `.wf-seg-btn.on` is the ONLY rule in index.css that distinguishes the active tier — there is
    // no `[aria-pressed="true"]` selector and no other differentiator. Every other test here reads
    // `aria-pressed`, so deleting the class half of the ternary would render four identical chips
    // with the whole file still green. Pinned in both halves for the same reason `far` is pinned on
    // the card AND on its drive line: each can be deleted alone.
    render(<Lens todayStr={TUESDAY} />);
    fireEvent.click(screen.getByRole('button', { name: '2h 30min' }));

    expect(screen.getByRole('button', { name: '2h 30min' })).toHaveClass('on');
    expect(screen.getByRole('button', { name: '45 min' })).not.toHaveClass('on');
  });

  it('names the group so the four buttons are not four loose ones', () => {
    // Their labels are bare durations: without the group's name, "45 min" announces as a duration
    // with no statement of what it does.
    render(<Lens />);
    expect(screen.getByRole('group', { name: 'Drive from home' })).toBeInTheDocument();
  });

  it('names its origin at both ends, so one control cannot wear two captions that disagree', () => {
    // The property the 2026-09-05 rename established, and the only one nothing pinned. The home
    // caption read `How far tonight` while the away caption already read `Drive from Keswick`, so
    // moving the origin silently dropped a time claim the gate had never honoured — the chips
    // filter every window the shell draws, not tonight's. `rerender` rather than two renders
    // because what is asserted is that the caption FOLLOWS the prop: two static renders would pass
    // against a component that ignored it. Until today `originBase` reached no test at all, and
    // the two captions were asserted in two different files, so nothing could see the pair.
    const { rerender } = render(<Lens />);
    expect(screen.getByRole('group', { name: 'Drive from home' })).toBeInTheDocument();

    rerender(<Lens originBase="Keswick" />);
    expect(screen.getByRole('group', { name: 'Drive from Keswick' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Drive from home' })).toBeNull();
  });

  it('draws no readout at all without a plan-level verdict: the count line is deleted (strip-back-plan.md SB2)', () => {
    render(<Lens todayStr={TUESDAY} />);
    expect(screen.queryByTestId('window-first-lens-readout')).toBeNull();
    expect(screen.getByTestId('window-first-lens')).not.toHaveTextContent(/spots|windows/);
  });
});

describe('WindowFirstLensBar — marking a temporary override', () => {
  beforeEach(() => localStorage.clear());

  it('shows neither the pill nor the reset while the bar sits on its default', () => {
    // Both mark a deviation. On the default there is none, and a permanently visible "today only"
    // would say the default itself expires.
    render(<Lens todayStr={TUESDAY} />);
    expect(screen.queryByTestId('window-first-lens-temporary')).toBeNull();
    expect(screen.queryByTestId('window-first-lens-reset')).toBeNull();
  });

  it('marks a chosen tier as today only and offers a named way back', () => {
    render(<Lens todayStr={TUESDAY} />);
    fireEvent.click(screen.getByRole('button', { name: 'Any' }));

    expect(screen.getByTestId('window-first-lens-temporary')).toHaveTextContent('today only');
    // Named for the tier it returns to, not "Reset": the user has to know what they are going back
    // to before pressing it.
    expect(screen.getByRole('button', { name: 'Back to 45 min' })).toBeInTheDocument();
  });

  it('names the weekend default on the reset when the weekend derived it', () => {
    render(<Lens todayStr={SATURDAY} />);
    fireEvent.click(screen.getByRole('button', { name: '45 min' }));
    expect(screen.getByRole('button', { name: 'Back to 2h 30min' })).toBeInTheDocument();
  });

  it('returns to the default and clears both marks', () => {
    render(<Lens todayStr={TUESDAY} />);
    fireEvent.click(screen.getByRole('button', { name: '2h 30min' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to 45 min' }));

    expect(pressed()).toEqual(['45 min']);
    expect(screen.queryByTestId('window-first-lens-temporary')).toBeNull();
    expect(screen.queryByTestId('window-first-lens-reset')).toBeNull();
  });

  it('renders no reset at all rather than an inert hidden one', () => {
    // The mock hides it with `display: none`, which leaves a button in the tab order that goes
    // nowhere — a control whose only visible effect is nothing, which §6 bans.
    render(<Lens todayStr={TUESDAY} />);
    expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
  });
});

describe('WindowFirstLensBar — the LITE treatment', () => {
  beforeEach(() => localStorage.clear());

  it('greys the control group and disables every tier', () => {
    // CLAUDE.md's PRO/ADMIN pattern, and plan §7 puts this bar in it. `disabled` as well as the
    // wrapper's pointer-events, because pointer-events does not stop a keyboard.
    render(<Lens locked />);

    expect(screen.getByTestId('window-first-lens-tiers').className).toContain('wf-lens-locked');
    for (const button of tiers()) expect(button).toBeDisabled();
  });

  it('leaves the control ungreyed for anyone who can use it', () => {
    // The negative half. Without it the assertion above passes on a bar that greys every role,
    // which is a strictly worse product than one that greys none.
    render(<Lens />);
    expect(screen.getByTestId('window-first-lens-tiers').className).not.toContain('wf-lens-locked');
  });

  it('⚠️ dims the tier buttons only: the caption is never inside the locked element (it failed color-contrast)', () => {
    render(<Lens locked />);

    const caption = document.getElementById('window-first-lens-tiers-label');
    expect(caption).not.toBeNull();
    expect(caption.closest('.wf-lens-locked')).toBeNull();
    expect(screen.getByTestId('window-first-lens-controls').className).not.toContain('wf-lens-locked');
    expect(screen.getByTestId('window-first-lens-upsell').closest('.wf-lens-locked')).toBeNull();
  });

  it('offers the upsell rather than a control that silently does nothing', () => {
    render(<Lens locked />);
    expect(screen.getByTestId('window-first-lens-upsell')).toHaveTextContent('Pro');
  });

  it('keeps the upsell OUTSIDE the greyed box, because it is not the inactive part', () => {
    // Measured on the running app: inside the wrapper the pill composites to 3.68:1 against AA's
    // 4.5:1 floor, and 12.59:1 outside it. WCAG 1.4.3 exempts an inactive component — which is
    // what licenses the greyed tiers — and does not exempt the call to action beside them.
    // `HotTopicStrip` already renders its own upsell as a sibling of the blurred content.
    render(<Lens locked />);
    expect(screen.getByTestId('window-first-lens-controls'))
      .not.toContainElement(screen.getByTestId('window-first-lens-upsell'));
  });

  it('pins to Any, so the greyed control withholds a tool and never a spot', () => {
    // "Breadcrumbs not paywalls". A tier a LITE user cannot widen would hide forecast content —
    // on a weekday, every spot past 45 minutes, with no route to it.
    render(<Lens locked todayStr={TUESDAY} />);
    expect(pressed()).toEqual(['Any']);
  });

  it('claims no override, however far Any sits from today\'s default', () => {
    // "today only" and the reset both mark a choice the user made. A locked user has made none,
    // so a bar that showed them would offer a way back from something they never did.
    render(<Lens locked todayStr={TUESDAY} />);
    expect(screen.queryByTestId('window-first-lens-temporary')).toBeNull();
    expect(screen.queryByTestId('window-first-lens-reset')).toBeNull();
  });

  it('closes the DOM route to the tiers, and stores nothing on the attempt', () => {
    // ⚠️ The click here proves LESS than it looks. React does not dispatch a click handler on a
    // `disabled` button, so this passes whether or not the hook guards the write — an earlier
    // version of this test was the whole coverage for that guard and a mutation deleting it
    // survived. What this pins is the DOM half: the button is unreachable and the render is
    // unmoved. The guard itself is exercised programmatically in `useReachLens.test.jsx`, which
    // is the only way to reach it.
    render(<Lens locked todayStr={TUESDAY} />);
    fireEvent.click(screen.getByRole('button', { name: '45 min' }));

    expect(screen.getByRole('button', { name: '45 min' })).toBeDisabled();
    expect(pressed()).toEqual(['Any']);
    expect(localStorage.getItem(PLAN_REACH_KEY)).toBeNull();
  });
});

describe('WindowFirstLensBar — the rating floor', () => {
  beforeEach(() => localStorage.clear());

  it('draws three floors and no fourth, because 5★ would usually empty the page', () => {
    // The bar's list is deliberately one step shorter than the drill-down's. A page-wide floor that
    // returns nothing on most nights is a control nobody presses twice; over one window's whole
    // list "only the best" is a real question, which is why the sheet keeps 5★ and this does not.
    render(<Lens />);
    expect(floors().map((b) => b.textContent)).toEqual(['Any rating', '3★+', '4★+']);
  });

  it('starts at "Any rating", so an existing reader sees the page they saw before', () => {
    render(<Lens />);
    expect(flooredOn()).toEqual(['Any rating']);
  });

  it('names its own group, so three bare stars are not three loose buttons', () => {
    render(<Lens />);
    expect(screen.getByRole('group', { name: 'Rated' })).toBeInTheDocument();
  });

  it('moves the pressed state, in aria and in the class a sighted reader sees', () => {
    render(<Lens />);
    fireEvent.click(screen.getByRole('button', { name: '4★+' }));

    expect(flooredOn()).toEqual(['4★+']);
    expect(screen.getByRole('button', { name: '4★+' })).toHaveClass('on');
    expect(screen.getByRole('button', { name: 'Any rating' })).not.toHaveClass('on');
  });

  it('persists the choice with NO day stamp — it is taste, not a today-only judgement', () => {
    render(<Lens />);
    fireEvent.click(screen.getByRole('button', { name: '3★+' }));

    const stored = JSON.parse(localStorage.getItem(PLAN_RATING_KEY));
    expect(stored).toEqual({ rating: '3' });
    // The whole difference from reach, pinned rather than described: `photocast.planReach` carries
    // `reachDay` and expires with it, and a floor that re-asked itself every morning would be the
    // same nagging in the other direction.
    expect(JSON.stringify(stored)).not.toContain('Day');
  });

  it('restores a stored floor on the next mount', () => {
    localStorage.setItem(PLAN_RATING_KEY, JSON.stringify({ rating: '4' }));
    render(<Lens />);
    expect(flooredOn()).toEqual(['4★+']);
  });

  it('ignores a 5★ left by the sheet-owned floor this replaces', () => {
    // The one migration the move needs, and it degrades in the safe direction: an unfiltered page
    // rather than six empty windows above a bar with no chip pressed.
    localStorage.setItem(PLAN_RATING_KEY, JSON.stringify({ rating: '5' }));
    render(<Lens />);
    expect(flooredOn()).toEqual(['Any rating']);
  });

  it('carries neither a "today only" pill nor a reset, because nothing here expires', () => {
    // The `Any rating` chip IS the reset, and it is on screen whenever the floor is. A second way
    // back would be §2.7's "marking the same fact twice" with no expiry to justify it.
    render(<Lens />);
    fireEvent.click(screen.getByRole('button', { name: '4★+' }));

    expect(screen.queryByTestId('window-first-lens-temporary')).toBeNull();
    expect(screen.queryByTestId('window-first-lens-reset')).toBeNull();
  });

  it('stays live for a LITE reader, while reach beside it is greyed', () => {
    // Plan §7 gates reach and not this: the floor needs no per-user data and withholds nothing a
    // role could not already see. Both halves asserted, because a rule greying everything would
    // pass the first alone.
    render(<Lens locked />);

    expect(screen.getByTestId('window-first-lens-rating').className).not.toContain('wf-lens-locked');
    for (const button of floors()) expect(button).not.toBeDisabled();
    for (const button of tiers()) expect(button).toBeDisabled();
  });

  it('marks the axis, so the selected chip is not the drive row\'s amber', () => {
    // `.wf-seg-rating .wf-seg-btn.on` is the ONLY rule that separates the two selected states, and
    // with two segmented controls in one bar an identical treatment reads as one long control that
    // has somehow been pressed twice. jsdom evaluates no CSS, so the class is what can be pinned —
    // the green itself and its 7.25:1 contrast were measured in a browser.
    render(<Lens />);
    expect(screen.getByTestId('window-first-lens-floors').className).toContain('wf-seg-rating');
    expect(screen.getByTestId('window-first-lens-tiers').className).not.toContain('wf-seg-rating');
  });

  it('does not restate the floor anywhere: the pressed chip says it', () => {
    render(<Lens />);
    fireEvent.click(screen.getByRole('button', { name: '4★+' }));
    expect(screen.queryByTestId('window-first-lens-readout')).toBeNull();
    expect(flooredOn()).toEqual(['4★+']);
  });
});

describe('WindowFirstLensBar — the readout is the verdict only', () => {
  beforeEach(() => localStorage.clear());
  const VERDICT = {
    lead: '0', text: 'spots at within 45 min', action: null, announce: 'Nothing matches',
  };

  it('renders nothing for the readout without a verdict, on a desktop', () => {
    render(<Lens />);
    expect(screen.queryByTestId('window-first-lens-readout')).toBeNull();
  });

  it('draws the verdict, and only the verdict, when there is one', () => {
    render(<Lens verdict={VERDICT} />);
    const readout = screen.getByTestId('window-first-lens-readout');
    expect(readout).toHaveAttribute('data-variant', 'verdict');
    expect(readout).toHaveTextContent('0 spots at within 45 min');
  });
});

describe('WindowFirstLensBar — the phone branch', () => {
  beforeEach(() => localStorage.clear());
  // `stubGlobal` is restored globally rather than inline, so an assertion that throws first cannot
  // leave every later file in this run believing it is on a phone.
  afterEach(() => vi.unstubAllGlobals());

  it('draws Drive and Rating as two disclosure buttons carrying their values, and no segmented group until opened', () => {
    // The phone's two chip rows became one row (Fell F5d): a one-of-N that does not fit is a disclosure button.
    asPhone();
    render(<Lens />);

    const drive = screen.getByTestId('window-first-lens-tiers-trigger');
    const rating = screen.getByTestId('window-first-lens-floors-trigger');
    expect(drive).toHaveTextContent('Drive');
    expect(drive).toHaveAttribute('aria-expanded', 'false');
    expect(rating).toHaveTextContent('Any rating');
    expect(rating).toHaveAttribute('aria-expanded', 'false');
    // "Rated" stays beside its button; at home the Drive caption is inside its button.
    expect(screen.getByText('Rated')).toBeInTheDocument();
    expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
    expect(screen.queryByTestId('window-first-lens-floors')).toBeNull();
  });

  it('names the origin beside the Drive button when away, and keeps the phone base name', () => {
    asPhone();
    render(<Lens originBase="Keswick" />);

    expect(screen.getByText('From Keswick')).toBeInTheDocument();
    const drive = screen.getByTestId('window-first-lens-tiers-trigger');
    // Visible words are in the name (WCAG 2.5.3): the caption, then the button's own text.
    expect(drive).toHaveAccessibleName(/^From Keswick .+/);
    fireEvent.click(drive);
    expect(screen.getByRole('group', { name: 'From Keswick' })).toBeInTheDocument();
  });

  it('opens the group in a non-modal popover, and a pick sets the value, closes it and returns focus to the button', () => {
    asPhone();
    render(<Lens />);
    const rating = screen.getByTestId('window-first-lens-floors-trigger');

    fireEvent.click(rating);
    expect(rating).toHaveAttribute('aria-expanded', 'true');
    const group = screen.getByTestId('window-first-lens-floors');
    expect(group).toHaveAttribute('role', 'group');
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Any rating', '3★+', '4★+']);
    expect(flooredOn()).toEqual(['Any rating']);

    fireEvent.click(within(group).getByRole('button', { name: '3★+' }));
    expect(screen.queryByTestId('window-first-lens-floors')).toBeNull();
    expect(rating).toHaveAttribute('aria-expanded', 'false');
    expect(rating).toHaveTextContent('3★+');
    expect(rating).toHaveFocus();
    expect(localStorage.getItem(PLAN_RATING_KEY)).toContain('3');
  });

  it('picks a drive tier the same way, through the same state', () => {
    asPhone();
    render(<Lens />);
    const drive = screen.getByTestId('window-first-lens-tiers-trigger');
    fireEvent.click(drive);
    fireEvent.click(screen.getByRole('button', { name: '2h 30min' }));
    expect(drive).toHaveTextContent('Drive 2h 30min');
    expect(drive).toHaveFocus();
    expect(screen.getByTestId('window-first-lens-temporary')).toBeInTheDocument();
  });

  it('closes on Escape and on an outside press, each returning focus to its button, and never both open', () => {
    asPhone();
    render(<Lens />);
    const drive = screen.getByTestId('window-first-lens-tiers-trigger');
    const rating = screen.getByTestId('window-first-lens-floors-trigger');

    fireEvent.click(drive);
    expect(screen.getByTestId('window-first-lens-tiers')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('window-first-lens-tiers'), { key: 'Escape' });
    expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
    expect(drive).toHaveFocus();

    fireEvent.click(rating);
    fireEvent.click(drive);
    expect(screen.queryByTestId('window-first-lens-floors')).toBeNull();
    expect(screen.getByTestId('window-first-lens-tiers')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('window-first-lens-tiers-catcher'));
    expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
    // An outside press returns focus to the button too (the MastheadToday precedent).
    expect(drive).toHaveFocus();
  });

  it('names each group once: the segmented group carries the name, its popover wrapper none', () => {
    asPhone();
    render(<Lens originBase="Keswick" />);
    fireEvent.click(screen.getByTestId('window-first-lens-tiers-trigger'));
    expect(screen.getAllByRole('group', { name: 'From Keswick' })).toHaveLength(1);
    expect(screen.getByTestId('window-first-lens-tiers-pop')).not.toHaveAttribute('role');
  });

  it('closes when focus leaves it (Tab out), without stealing focus back', () => {
    asPhone();
    render(<Lens />);
    const drive = screen.getByTestId('window-first-lens-tiers-trigger');
    fireEvent.click(drive);
    const outside = screen.getByTestId('outside');
    outside.focus();
    fireEvent.blur(drive, { relatedTarget: outside });
    expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
    expect(outside).toHaveFocus();
  });

  it('on a Lite phone the Drive button carries the Pro pill and opens the worded upsell, never a link or a greyed group', () => {
    asPhone();
    render(<Lens locked />);
    const drive = screen.getByTestId('window-first-lens-tiers-trigger');
    expect(within(drive).getByTestId('window-first-lens-upsell')).toHaveTextContent('Pro');
    expect(drive).toBeEnabled();
    // The pill is inside the button, not a second one beside the row.
    expect(screen.getAllByTestId('window-first-lens-upsell')).toHaveLength(1);
    fireEvent.click(drive);
    expect(screen.getByTestId('window-first-lens-upsell-body')).toHaveTextContent('Pro filters every window');
    expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
    expect(screen.getByTestId('window-first-lens-tiers-pop').querySelector('a')).toBeNull();
    fireEvent.click(screen.getByTestId('guide-why'));
    expect(mockOpenGuide).toHaveBeenCalledWith('planning', 'lens', expect.any(Object));
    // The popover closes on focus-out, so the guide hands focus back to the button, which outlives it.
    const { returnFocus } = mockOpenGuide.mock.calls.at(-1)[2];
    expect(returnFocus()).toBe(drive);
    // The Rating control is never gated.
    expect(screen.getByTestId('window-first-lens-floors-trigger')).toBeEnabled();
  });

  it('keeps the desktop and tablet segmented controls when the viewport is not a phone', () => {
    // The negative half: nothing of the disclosure is drawn at 640px and up.
    render(<Lens />);
    expect(screen.queryByTestId('window-first-lens-tiers-trigger')).toBeNull();
    expect(screen.queryByTestId('window-first-lens-floors-trigger')).toBeNull();
    expect(tiers()).toHaveLength(4);
    expect(floors()).toHaveLength(3);
  });

  it('draws no readout on a phone without a verdict, and the verdict in its own row with one', () => {
    asPhone();
    const { unmount } = render(<Lens />);
    expect(screen.queryByTestId('window-first-lens-readout')).toBeNull();
    unmount();
    render(<Lens verdict={{ lead: '0', text: 'spots', action: null, announce: 'none' }} />);
    const readout = screen.getByTestId('window-first-lens-readout');
    expect(readout).toHaveAttribute('data-variant', 'verdict');
    expect(readout).toHaveClass('wf-lens-count');
  });

  it('puts the override marks after the two chip rows on a phone, and between the two controls on a desktop', () => {
    asPhone();
    const { unmount } = render(<Lens />);
    fireEvent.click(screen.getByTestId('window-first-lens-tiers-trigger'));
    fireEvent.click(screen.getByRole('button', { name: 'Any' }));
    const floorsGroup = screen.getByTestId('window-first-lens-rating');
    const pill = screen.getByTestId('window-first-lens-temporary');
    expect(floorsGroup.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    vi.unstubAllGlobals();

    render(<Lens />);
    fireEvent.click(screen.getByRole('button', { name: 'Any' }));
    const desktopFloors = screen.getByTestId('window-first-lens-rating');
    const desktopPill = screen.getByTestId('window-first-lens-temporary');
    expect(desktopFloors.compareDocumentPosition(desktopPill) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('draws the verdict in the desktop readout box when the viewport is not a phone', () => {
    // The negative half. Without it every assertion above passes on a bar that renders the phone
    // arm unconditionally, which is a strictly worse product than one that never does.
    render(<Lens verdict={{ lead: '0', text: 'spots', action: null, announce: 'none' }} />);

    const readout = screen.getByTestId('window-first-lens-readout');
    expect(readout).toHaveAttribute('data-variant', 'verdict');
    expect(readout).toHaveClass('wf-lens-res');
  });
});

describe('WindowFirstLensBar — what it no longer offers', () => {
  it('⚠️ draws no Order control at all', () => {
    // The deletion test the M2 ledger asks for. Without it the segment could be re-added — with its
    // storage key, its ranking and the pane ordering that went with it — and the whole suite would
    // stay green, because every other assertion in this file is about a control that is present.
    // The Order axis went with the card list: a matrix has one order, and it is time.
    render(<Lens />);
    expect(screen.queryByTestId('window-first-lens-orders')).toBeNull();
    expect(screen.queryByTestId('window-first-lens-order')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Best' })).toBeNull();
  });
});

describe('WindowFirstLensBar — guide doors (G3)', () => {
  beforeEach(() => mockOpenGuide.mockClear());

  it('draws a ? at the end of the bar that opens planning#lens', () => {
    render(<Lens />);
    const link = within(screen.getByTestId('window-first-lens')).getByTestId('guide-link');
    expect(link).toHaveAccessibleName('How the drive and rating bar works');
    fireEvent.click(link);
    expect(mockOpenGuide).toHaveBeenCalledWith('planning', 'lens', expect.any(Object));
  });

  it('on a phone the ? ends the Rated row, inside its group, with no readout to carry it', () => {
    asPhone();
    render(<Lens />);
    expect(screen.queryByTestId('window-first-lens-readout')).toBeNull();
    expect(within(screen.getByTestId('window-first-lens-rating')).getByTestId('guide-link')).toBeInTheDocument();
    expect(screen.getAllByTestId('guide-link')).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('shows "What does this do?" beside the Pro pill only while the drive row is locked (LITE vs PRO)', () => {
    const { unmount } = render(<Lens locked />);
    const why = screen.getByTestId('guide-why');
    expect(why).toHaveTextContent('What does this do?');
    // Outside the greyed segment, with the pill: pointer-events:none would make it unpressable inside.
    expect(screen.getByTestId('window-first-lens-controls')).not.toContainElement(why);
    fireEvent.click(why);
    expect(mockOpenGuide).toHaveBeenCalledWith('planning', 'lens', expect.any(Object));
    unmount();
    render(<Lens />);
    expect(screen.queryByTestId('guide-why')).toBeNull();
  });
});
