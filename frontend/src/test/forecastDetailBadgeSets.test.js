import { describe, it, expect } from 'vitest';
import { detailBadges, generatedFooter } from '../utils/forecastDetailFacts.js';
import { formatEventTimeUk } from '../utils/conversions.js';

/** The whole badge list for each tier, field for field and in order: no field may appear, vanish or move. */

const DETAIL = {
  aerosolOpticalDepth: 0.5,
  inversionPotential: 'MODERATE',
  mistPotential: 'FOGBOUND',
  bluebellScore: 4,
  solarEventTime: '2026-08-14T19:41:00',
  nextHighTideTime: '2026-08-14T20:30:00',
  seaState: 'Slight',
  significantWaveHeightMetres: 0.6,
  surgeTotalMetres: 0.7,
  surgeRiskLevel: 'HIGH',
};

const SEA = { key: 'sea-state', tone: 'sea', icon: 'BIG_SEAS', text: 'Seas 0.6 m · Slight' };
const SURGE = { key: 'surge', tone: 'amber', icon: 'STORM_SURGE', text: 'Surge 0.7 m above normal' };

const keysOf = (badges) => badges.map((b) => Object.keys(b));

describe('detailBadges — the whole list per tier', () => {
  it('is the seven badges for a Pro reader', () => {
    const badges = detailBadges(DETAIL, { eventType: 'SUNSET', isPro: true });

    expect(badges).toStrictEqual([
      {
        key: 'dust', tone: 'amber', icon: 'DUST',
        text: 'Elevated dust (e.g. Saharan dust) — expect unusually vivid warm tones',
      },
      {
        key: 'inversion', tone: 'blue', icon: 'INVERSION',
        text: 'Moderate cloud inversion — cloud blanket below viewpoint possible',
      },
      { key: 'mist', tone: 'amber', icon: 'MIST', text: 'Fogbound' },
      { key: 'bluebell', tone: 'indigo-strong', icon: 'BLUEBELL', text: 'Bluebell: 4/5' },
      {
        key: 'rising-tide', tone: 'amber', glyph: '⚠️',
        text: `Rising tide — high at ${formatEventTimeUk(DETAIL.nextHighTideTime)} (49 min after sunset)`,
      },
      SEA,
      SURGE,
    ]);
    expect(keysOf(badges)).toEqual([
      ['key', 'tone', 'icon', 'text'], ['key', 'tone', 'icon', 'text'], ['key', 'tone', 'icon', 'text'],
      ['key', 'tone', 'icon', 'text'], ['key', 'tone', 'glyph', 'text'], ['key', 'tone', 'icon', 'text'],
      ['key', 'tone', 'icon', 'text'],
    ]);
  });

  it('is plain dust, the locked bluebell, the sea and the surge for a Lite reader', () => {
    const badges = detailBadges(DETAIL, { eventType: 'SUNSET', isPro: false });

    expect(badges).toStrictEqual([
      { key: 'dust', tone: 'amber', icon: 'DUST', text: 'High aerosols' },
      {
        key: 'bluebell', tone: 'indigo', icon: 'BLUEBELL', locked: true,
        text: 'Bluebell conditions — Upgrade to Pro',
      },
      SEA,
      SURGE,
    ]);
    expect(keysOf(badges)[1]).toEqual(['key', 'tone', 'icon', 'locked', 'text']);
  });
});

describe('generatedFooter — a stand-down and a plain row, with and without a model', () => {
  const forecast = { forecastRunAt: '2026-08-14T05:00:00', triageReason: 'TIDE_MISALIGNED' };

  it.each([
    [null, true, false, 'not evaluated by Claude due to tide not aligned with location preference'],
    ['WILDLIFE', false, false, 'not evaluated by Claude due to regional conditions predicted poor'],
  ])('model %s, pro %s', (evaluationModel, isPro, fromSlot, clause) => {
    const text = generatedFooter(forecast, { evaluationModel }, false, isPro, fromSlot);

    expect(text.startsWith('Forecast generated: ')).toBe(true);
    expect(text.endsWith(`(${clause})`)).toBe(true);
  });

  it('says nothing about a stand-down that a live rating outranks', () => {
    expect(generatedFooter(forecast, null, true, true, true)).toBeNull();
    expect(generatedFooter(forecast, null, true)).not.toContain('Claude');
  });
});
