import { describe, it, expect, vi } from 'vitest';
import {
  SEVERITY, activates, activationProps, alertKeyFor, buildMeterVars,
  bzFacts, cardWhenLabel, ctaText, deriveModel, doorKind, formatBz, formatDetectedAt, hiddenByOvercast,
  isAllOvercast, isBannerRendering, isExpanded, isViewlineEnabled, levelWordFor, mapLens, rootClassName,
  rootVars, siteFacts, siteNoun, spokenViewline, stripDetail, stripHeadline, viewlineSummaryFor,
} from '../utils/auroraBannerModel.js';

const NOW = new Date('2026-12-05T12:00:00Z');

describe('severity tables (fresh load)', () => {
  it('builds the rows from a freshly evaluated module', async () => {
    // The tables are module-level, so evaluate the module again rather than trust the first load.
    vi.resetModules();
    const fresh = await import('../utils/auroraBannerModel.js');
    expect(fresh.SEVERITY).toEqual({
      MODERATE: { acc: '#23E3B2', ink: '#8CE6B6', fill: 62, curtain: 0.5, breathes: false },
      STRONG: { acc: '#C2FFEC', ink: '#A8FFC4', fill: 92, curtain: 1, breathes: true },
      SEVERE: { acc: '#C2FFEC', ink: '#A8FFC4', fill: 92, curtain: 1, breathes: true },
      EXTREME: { acc: '#C2FFEC', ink: '#A8FFC4', fill: 92, curtain: 1, breathes: true },
    });
    expect(Object.isFrozen(fresh.SEVERITY)).toBe(true);
    expect(Object.isFrozen(fresh.SEVERITY.STRONG)).toBe(true);
    expect(fresh.LEVEL_WORDS).toEqual({ MODERATE: 'Moderate', STRONG: 'Strong', SEVERE: 'Severe', EXTREME: 'Extreme' });
    expect(fresh.METER_BARS).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(fresh.METER_GLOW_FROM).toBe(6);
  });

});

describe('buildMeterVars', () => {
  it('maps the nine bars onto the ramp, 1 star to 5 stars', () => {
    const vars = buildMeterVars();
    expect(Object.keys(vars)).toEqual([
      '--bar-0', '--bar-1', '--bar-2', '--bar-3', '--bar-4', '--bar-5', '--bar-6', '--bar-7', '--bar-8',
    ]);
    expect(vars).toEqual({
      '--bar-0': '#3A4670',
      '--bar-1': '#2F5278',
      '--bar-2': '#245E80',
      '--bar-3': '#1C7A85',
      '--bar-4': '#14968A',
      '--bar-5': '#1CBD9E',
      '--bar-6': '#23E3B2',
      '--bar-7': '#73F1CF',
      '--bar-8': '#C2FFEC',
    });
  });
});

describe('formatDetectedAt', () => {
  it('shows only the UK time for a detection on the same UK day', () => {
    expect(formatDetectedAt('2026-12-05T09:34:00Z', NOW)).toBe('09:34');
  });

  it('prefixes yesterday for a detection on the previous UK day', () => {
    expect(formatDetectedAt('2026-12-04T21:34:00Z', NOW)).toBe('yesterday 21:34');
  });

  it('prints the UK date for an older detection, on the BST clock', () => {
    expect(formatDetectedAt('2026-04-03T20:34:00Z', NOW)).toBe('3 Apr 21:34');
  });

  it('returns null for a missing or unparseable timestamp', () => {
    expect(formatDetectedAt(null, NOW)).toBeNull();
    expect(formatDetectedAt('garbage', NOW)).toBeNull();
  });
});

describe('formatBz', () => {
  it('prints a negative reading with a true minus sign', () => {
    expect(formatBz(-9.24)).toBe('−9.2');
  });

  it('prints a positive reading with a plus sign', () => {
    expect(formatBz(3.26)).toBe('+3.3');
  });

  it('prints zero without a sign', () => {
    expect(formatBz(0)).toBe('0.0');
  });

  it('judges the sign on the rounded value so -0.04 is plain zero', () => {
    expect(formatBz(-0.04)).toBe('0.0');
    expect(formatBz(0.04)).toBe('0.0');
  });
});

describe('overcast gate', () => {
  it('is all overcast when sites exist and none is clear', () => {
    expect(isAllOvercast({ darkSkyLocationCount: 4, clearLocationCount: 0 })).toBe(true);
  });

  it('is not overcast when at least one site is clear', () => {
    expect(isAllOvercast({ darkSkyLocationCount: 4, clearLocationCount: 1 })).toBe(false);
  });

  it('fails open when the clear count is unknown', () => {
    expect(isAllOvercast({ darkSkyLocationCount: 4, clearLocationCount: null })).toBe(false);
    expect(isAllOvercast({ darkSkyLocationCount: 4 })).toBe(false);
  });

  it('is not overcast when there are no dark-sky sites', () => {
    expect(isAllOvercast({ darkSkyLocationCount: 0, clearLocationCount: 0 })).toBe(false);
  });

  it('hides a real MODERATE alert under full overcast', () => {
    expect(hiddenByOvercast({ level: 'MODERATE', darkSkyLocationCount: 3, clearLocationCount: 0 })).toBe(true);
  });

  it('never hides a STRONG storm under full overcast', () => {
    expect(hiddenByOvercast({ level: 'STRONG', darkSkyLocationCount: 3, clearLocationCount: 0 })).toBe(false);
  });

  it('never hides a simulated alert under full overcast', () => {
    expect(hiddenByOvercast({
      level: 'MODERATE', simulated: true, darkSkyLocationCount: 3, clearLocationCount: 0,
    })).toBe(false);
  });

  it('does not hide when the sky is not fully overcast', () => {
    expect(hiddenByOvercast({ level: 'MODERATE', darkSkyLocationCount: 3, clearLocationCount: 2 })).toBe(false);
  });
});

describe('levelWordFor', () => {
  it('uses the table word for a known level', () => {
    expect(levelWordFor('EXTREME')).toBe('Extreme');
  });

  it('title-cases an unknown level', () => {
    expect(levelWordFor('WEIRD')).toBe('Weird');
  });

  it('falls back to Alert with no level', () => {
    expect(levelWordFor(undefined)).toBe('Alert');
    expect(levelWordFor('')).toBe('Alert');
  });
});

describe('siteFacts', () => {
  it('counts the clear sites once triage has run', () => {
    expect(siteFacts({ darkSkyLocationCount: 5, clearLocationCount: 2 })).toEqual({ siteCount: 2, sitesClear: true });
  });

  it('counts the dark-sky total, not clear, before triage', () => {
    expect(siteFacts({ darkSkyLocationCount: 5 })).toEqual({ siteCount: 5, sitesClear: false });
  });

  it('has no count without dark-sky sites', () => {
    expect(siteFacts({ darkSkyLocationCount: 0, clearLocationCount: 3 })).toEqual({ siteCount: null, sitesClear: false });
    expect(siteFacts({})).toEqual({ siteCount: null, sitesClear: false });
  });
});

describe('bzFacts', () => {
  const strong = SEVERITY.STRONG;
  const moderate = SEVERITY.MODERATE;

  it('words a live Bz and breathes when southward on a row that moves', () => {
    expect(bzFacts(strong, true, -9.24)).toEqual({ bzText: '−9.2', breathing: true });
  });

  it('does not breathe at exactly -1 nT', () => {
    expect(bzFacts(strong, true, -1)).toEqual({ bzText: '−1.0', breathing: false });
  });

  it('does not breathe on a row that never moves', () => {
    expect(bzFacts(moderate, true, -9)).toEqual({ bzText: '−9.0', breathing: false });
  });

  it('has no Bz for a forecast or simulated alert', () => {
    expect(bzFacts(strong, false, -9)).toEqual({ bzText: null, breathing: false });
  });

  it('has no Bz when the reading is missing', () => {
    expect(bzFacts(strong, true, null)).toEqual({ bzText: null, breathing: false });
    expect(bzFacts(strong, true, undefined)).toEqual({ bzText: null, breathing: false });
  });
});

describe('deriveModel', () => {
  const live = {
    level: 'STRONG',
    gScale: 'G3',
    kp: 6.4,
    bzNanoTesla: -8.1,
    darkSkyLocationCount: 6,
    clearLocationCount: 4,
    description: 'Aurora likely',
    detectedAt: '2026-12-05T09:34:00Z',
  };
  const field = { best: { name: 'Kielder', stars: 4, id: 9 } };

  it('derives a live STRONG model with every field', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      expect(deriveModel(live, field)).toEqual({
        simulated: false,
        forecast: false,
        sev: SEVERITY.STRONG,
        levelWord: 'Strong',
        pillText: 'Strong · G3',
        kp: 6,
        allOvercast: false,
        siteCount: 4,
        sitesClear: true,
        bzText: '−8.1',
        breathing: true,
        description: 'Aurora likely',
        detected: '09:34',
        best: { name: 'Kielder', stars: 4 },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks a simulated alert, drops Bz, detection and best, and adds the simulated suffix', () => {
    expect(deriveModel({ ...live, simulated: true }, field)).toEqual({
      simulated: true,
      forecast: false,
      sev: SEVERITY.STRONG,
      levelWord: 'Strong',
      pillText: 'Strong · G3 · simulated',
      kp: 6,
      allOvercast: false,
      siteCount: 4,
      sitesClear: true,
      bzText: null,
      breathing: false,
      description: 'Aurora likely',
      detected: null,
      best: null,
    });
  });

  it('marks a forecast alert, prefers the forecast Kp, drops Bz and detection, and keeps the best site', () => {
    expect(deriveModel({ ...live, triggerType: 'forecast', forecastKp: 7.5 }, field)).toEqual({
      simulated: false,
      forecast: true,
      sev: SEVERITY.STRONG,
      levelWord: 'Strong',
      pillText: 'Strong · G3',
      kp: 8,
      allOvercast: false,
      siteCount: 4,
      sitesClear: true,
      bzText: null,
      breathing: false,
      description: 'Aurora likely',
      detected: null,
      best: { name: 'Kielder', stars: 4 },
    });
  });

  it('falls back to the MODERATE row and a title-cased word for an unknown level', () => {
    expect(deriveModel({ level: 'WEIRD' }, null)).toEqual({
      simulated: false,
      forecast: false,
      sev: SEVERITY.MODERATE,
      levelWord: 'Weird',
      pillText: 'Weird',
      kp: null,
      allOvercast: false,
      siteCount: null,
      sitesClear: false,
      bzText: null,
      breathing: false,
      description: undefined,
      detected: null,
      best: null,
    });
  });

  it('flags full overcast', () => {
    const m = deriveModel({ level: 'MODERATE', darkSkyLocationCount: 2, clearLocationCount: 0 }, null);
    expect(m.allOvercast).toBe(true);
    expect(m.siteCount).toBe(0);
  });
});

describe('rootVars', () => {
  it('emits the severity colours and the fill twice', () => {
    expect(rootVars({ sev: SEVERITY.MODERATE })).toEqual({
      '--acc': '#23E3B2',
      '--acc-ink': '#8CE6B6',
      '--fill': '62%',
      '--fill-ratio': '0.62',
      '--curtain': '0.5',
    });
  });

  it('merges extra properties last', () => {
    expect(rootVars({ sev: SEVERITY.STRONG }, { '--bar-0': '#000000' })).toEqual({
      '--acc': '#C2FFEC',
      '--acc-ink': '#A8FFC4',
      '--fill': '92%',
      '--fill-ratio': '0.92',
      '--curtain': '1',
      '--bar-0': '#000000',
    });
  });
});

describe('spokenViewline', () => {
  it('adds a full stop when the sentence has no terminal punctuation', () => {
    expect(spokenViewline('  The line is over Skye ')).toBe('The line is over Skye.');
  });

  it('keeps a sentence that already ends in . ! or ?', () => {
    expect(spokenViewline('Clear skies.')).toBe('Clear skies.');
    expect(spokenViewline('Look north!')).toBe('Look north!');
    expect(spokenViewline('Is it visible?')).toBe('Is it visible?');
  });

  it('treats punctuation before a closing quote or bracket as terminal', () => {
    expect(spokenViewline('He said "go."')).toBe('He said "go."');
    expect(spokenViewline('(see below.)')).toBe('(see below.)');
    expect(spokenViewline('It’s “done.”')).toBe('It’s “done.”');
  });

  it('does not treat a mid-sentence full stop as terminal', () => {
    expect(spokenViewline('Line at 55.5 north')).toBe('Line at 55.5 north.');
  });
});

describe('ctaText', () => {
  const door = () => {};

  it('uses the simulated door words for a simulated alert with a door', () => {
    expect(ctaText({ simulated: true }, door, 'Ops', 'Map', 'Test')).toBe('Ops');
  });

  it('uses the no-door words for a simulated alert without one', () => {
    expect(ctaText({ simulated: true }, null, 'Ops', 'Map', 'Test')).toBe('Test');
  });

  it('uses the real door words for a real alert with a door', () => {
    expect(ctaText({ simulated: false }, door, 'Ops', 'Map', 'Test')).toBe('Map');
  });

  it('has no call to action for a real alert without a door', () => {
    expect(ctaText({ simulated: false }, null, 'Ops', 'Map', 'Test')).toBeNull();
  });
});

describe('activates', () => {
  const root = {};

  it('activates on Enter pressed on the root itself', () => {
    expect(activates({ target: root, currentTarget: root, key: 'Enter' })).toBe(true);
  });

  it('activates on Space pressed on the root itself', () => {
    expect(activates({ target: root, currentTarget: root, key: ' ' })).toBe(true);
  });

  it('ignores other keys', () => {
    expect(activates({ target: root, currentTarget: root, key: 'a' })).toBe(false);
  });

  it('ignores a key bubbling from a child such as the dismiss button', () => {
    expect(activates({ target: {}, currentTarget: root, key: 'Enter' })).toBe(false);
  });
});

describe('activationProps', () => {
  it('is a statement without a door: no press, no tab stop', () => {
    expect(activationProps(null)).toEqual({
      onClick: undefined, onKeyDown: undefined, tabIndex: undefined, 'data-actionable': 'false',
    });
  });

  it('is a button with a door: click handler, key handler, tab stop', () => {
    const door = vi.fn();
    const props = activationProps(door);
    expect(props.onClick).toBe(door);
    expect(props.tabIndex).toBe(0);
    expect(props['data-actionable']).toBe('true');
    expect(Object.keys(props)).toEqual(['onClick', 'onKeyDown', 'tabIndex', 'data-actionable']);
    expect(typeof props.onKeyDown).toBe('function');
  });

  it('opens the door on Space but not on another key', () => {
    const door = vi.fn();
    const root = {};
    const onKeyDown = activationProps(door).onKeyDown;
    onKeyDown({ target: root, currentTarget: root, key: ' ', preventDefault: vi.fn() });
    expect(door).toHaveBeenCalledTimes(1);
    onKeyDown({ target: root, currentTarget: root, key: 'a', preventDefault: vi.fn() });
    expect(door).toHaveBeenCalledTimes(1);
  });

  it('opens the door on Enter at the root and prevents the default', () => {
    const door = vi.fn();
    const root = {};
    const preventDefault = vi.fn();
    activationProps(door).onKeyDown({ target: root, currentTarget: root, key: 'Enter', preventDefault });
    expect(door).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a key bubbling from a child', () => {
    const door = vi.fn();
    const preventDefault = vi.fn();
    activationProps(door).onKeyDown({ target: {}, currentTarget: {}, key: 'Enter', preventDefault });
    expect(door).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe('siteNoun', () => {
  it('is singular for one', () => {
    expect(siteNoun(1)).toBe('site');
  });

  it('is plural for zero and many', () => {
    expect(siteNoun(0)).toBe('sites');
    expect(siteNoun(12)).toBe('sites');
  });
});

describe('rootClassName', () => {
  it('is the base class alone for a live, still banner', () => {
    expect(rootClassName('wf-aurora-card', { simulated: false, breathing: false })).toBe('wf-aurora-card');
  });

  it('adds the simulated marker', () => {
    expect(rootClassName('wf-aurora-strip', { simulated: true, breathing: false }))
      .toBe('wf-aurora-strip wf-aurora-simulated');
  });

  it('adds the breathing marker', () => {
    expect(rootClassName('wf-aurora-card', { simulated: false, breathing: true }))
      .toBe('wf-aurora-card wf-aurora-breathe');
  });

  it('adds both markers in order', () => {
    expect(rootClassName('wf-aurora-card', { simulated: true, breathing: true }))
      .toBe('wf-aurora-card wf-aurora-simulated wf-aurora-breathe');
  });
});

describe('card and strip words', () => {
  it('words the card by kind', () => {
    expect(cardWhenLabel({ simulated: true, forecast: false })).toBe('Simulated');
    expect(cardWhenLabel({ simulated: false, forecast: true })).toBe('Forecast · tonight');
    expect(cardWhenLabel({ simulated: false, forecast: false })).toBe('Active now');
  });

  it('words the strip headline by kind', () => {
    expect(stripHeadline({ simulated: true, forecast: false })).toBe('Aurora simulated');
    expect(stripHeadline({ simulated: false, forecast: true })).toBe('Aurora tonight');
    expect(stripHeadline({ simulated: false, forecast: false })).toBe('Aurora active now');
  });
});

describe('stripDetail', () => {
  const best = { name: 'Kielder', stars: 4 };

  it('says all sites overcast under full overcast, even with a best site', () => {
    expect(stripDetail({ allOvercast: true, best, siteCount: 3, sitesClear: true }))
      .toEqual({ showBest: false, detail: 'all sites overcast' });
  });

  it('shows the best site and no text run when a best site exists', () => {
    expect(stripDetail({ allOvercast: false, best, siteCount: 3, sitesClear: true }))
      .toEqual({ showBest: best, detail: null });
  });

  it('words a clear count when there is no best site', () => {
    expect(stripDetail({ allOvercast: false, best: null, siteCount: 3, sitesClear: true }))
      .toEqual({ showBest: null, detail: '3 dark sites clear' });
  });

  it('words a dark-sky total without "clear" before triage', () => {
    expect(stripDetail({ allOvercast: false, best: null, siteCount: 1, sitesClear: false }))
      .toEqual({ showBest: null, detail: '1 dark site' });
  });

  it('has no detail with no best site and no count', () => {
    expect(stripDetail({ allOvercast: false, best: null, siteCount: null, sitesClear: false }))
      .toEqual({ showBest: null, detail: null });
  });
});

describe('rendering, identity and expansion', () => {
  const moderate = { level: 'MODERATE' };
  const strong = { level: 'STRONG' };

  it('renders an alert-worthy status that is not dismissed or overcast', () => {
    expect(isBannerRendering(moderate, false)).toBe(true);
  });

  it('does not render without a status', () => {
    expect(isBannerRendering(null, false)).toBe(false);
  });

  it('does not render a QUIET status', () => {
    expect(isBannerRendering({ level: 'QUIET' }, false)).toBe(false);
  });

  it('does not render a dismissed level', () => {
    expect(isBannerRendering(moderate, true)).toBe(false);
  });

  it('does not render under the overcast gate', () => {
    expect(isBannerRendering({ ...moderate, darkSkyLocationCount: 2, clearLocationCount: 0 }, false)).toBe(false);
  });

  it('keys the alert by level and simulated flag', () => {
    expect(alertKeyFor({ level: 'STRONG', simulated: true }, true)).toBe('STRONG|true');
    expect(alertKeyFor({ level: 'MODERATE' }, true)).toBe('MODERATE|false');
  });

  it('has no alert key while nothing renders', () => {
    expect(alertKeyFor(moderate, false)).toBeNull();
  });

  it('opens STRONG expanded and MODERATE collapsed by default on a wide screen', () => {
    const base = { isMobile: false, rendering: true, override: null, alertKey: 'k' };
    expect(isExpanded({ ...base, status: strong })).toBe(true);
    expect(isExpanded({ ...base, status: moderate })).toBe(false);
  });

  it('never expands on a phone', () => {
    expect(isExpanded({
      isMobile: true, rendering: true, override: null, alertKey: 'k', status: strong,
    })).toBe(false);
  });

  it('never expands while nothing renders', () => {
    expect(isExpanded({
      isMobile: false, rendering: false, override: null, alertKey: null, status: strong,
    })).toBe(false);
  });

  it('follows the reader\'s override while its key matches the alert', () => {
    const base = { isMobile: false, rendering: true, alertKey: 'STRONG|false', status: strong };
    expect(isExpanded({ ...base, override: { key: 'STRONG|false', expanded: false } })).toBe(false);
    expect(isExpanded({ ...base, status: moderate, override: { key: 'STRONG|false', expanded: true } })).toBe(true);
  });

  it('ignores an override left over from another alert', () => {
    expect(isExpanded({
      isMobile: false, rendering: true, alertKey: 'STRONG|false', status: strong,
      override: { key: 'MODERATE|false', expanded: false },
    })).toBe(true);
  });
});

describe('isViewlineEnabled', () => {
  const all = {
    status: { level: 'STRONG' }, dismissed: false, isMobile: false, field: { spots: [] }, expanded: true,
  };

  it('asks for a line when every gate holds', () => {
    expect(isViewlineEnabled(all)).toBe(true);
  });

  it('does not ask for a simulated alert', () => {
    expect(isViewlineEnabled({ ...all, status: { level: 'STRONG', simulated: true } })).toBe(false);
  });

  it('does not ask once dismissed', () => {
    expect(isViewlineEnabled({ ...all, dismissed: true })).toBe(false);
  });

  it('does not ask on a phone', () => {
    expect(isViewlineEnabled({ ...all, isMobile: true })).toBe(false);
  });

  it('does not ask without a rated field', () => {
    expect(isViewlineEnabled({ ...all, field: null })).toBe(false);
  });

  it('does not ask for a banner hidden by the overcast gate', () => {
    expect(isViewlineEnabled({
      ...all, status: { level: 'MODERATE', darkSkyLocationCount: 2, clearLocationCount: 0 },
    })).toBe(false);
  });

  it('does not ask while collapsed', () => {
    expect(isViewlineEnabled({ ...all, expanded: false })).toBe(false);
  });
});

describe('viewlineSummaryFor', () => {
  const line = { active: true, summary: 'Line over Skye' };

  it('speaks the summary when the line is drawn, requested and active', () => {
    expect(viewlineSummaryFor(true, true, line)).toBe('Line over Skye');
  });

  it('is silent when the thumbnail did not draw the line', () => {
    expect(viewlineSummaryFor(false, true, line)).toBeNull();
  });

  it('is silent when the request gate is closed', () => {
    expect(viewlineSummaryFor(true, false, line)).toBeNull();
  });

  it('is silent for an inactive line', () => {
    expect(viewlineSummaryFor(true, true, { active: false, summary: 'x' })).toBeNull();
  });

  it('is silent for a non-string or blank summary', () => {
    expect(viewlineSummaryFor(true, true, { active: true, summary: 5 })).toBeNull();
    expect(viewlineSummaryFor(true, true, { active: true, summary: '   ' })).toBeNull();
    expect(viewlineSummaryFor(true, true, { active: true })).toBeNull();
  });

  it('is silent with no viewline', () => {
    expect(viewlineSummaryFor(true, true, null)).toBeNull();
    expect(viewlineSummaryFor(true, true, undefined)).toBeNull();
  });
});

describe('doorKind', () => {
  const handler = () => {};

  it('opens Operations for a simulated alert with a handler', () => {
    expect(doorKind({ simulated: true, onOpenSimulated: handler, onViewOnMap: handler, nightRowAvailable: true }))
      .toBe('simulated');
  });

  it('has no door for a simulated alert without a handler, whatever the map offers', () => {
    expect(doorKind({ simulated: true, onOpenSimulated: null, onViewOnMap: handler, nightRowAvailable: true }))
      .toBeNull();
  });

  it('opens the map for a real alert with a handler and a night row', () => {
    expect(doorKind({ simulated: false, onOpenSimulated: handler, onViewOnMap: handler, nightRowAvailable: true }))
      .toBe('map');
  });

  it('has no door for a real alert without a night row', () => {
    expect(doorKind({ simulated: false, onOpenSimulated: null, onViewOnMap: handler, nightRowAvailable: false }))
      .toBeNull();
  });

  it('has no door for a real alert without a handler', () => {
    expect(doorKind({ simulated: false, onOpenSimulated: null, onViewOnMap: null, nightRowAvailable: true }))
      .toBeNull();
  });
});

describe('mapLens', () => {
  it('reads the rating floor and the reach limit', () => {
    expect(mapLens({ minRating: 3 }, { tier: { limitMinutes: 45 } })).toEqual({ minRating: 3, limitMinutes: 45 });
  });

  it('keeps a zero rating floor and a zero limit', () => {
    expect(mapLens({ minRating: 0 }, { tier: { limitMinutes: 0 } })).toEqual({ minRating: 0, limitMinutes: 0 });
  });

  it('uses null for every missing link', () => {
    expect(mapLens(null, undefined)).toEqual({ minRating: null, limitMinutes: null });
    expect(mapLens({}, { tier: null })).toEqual({ minRating: null, limitMinutes: null });
    expect(mapLens(undefined, {})).toEqual({ minRating: null, limitMinutes: null });
  });
});
