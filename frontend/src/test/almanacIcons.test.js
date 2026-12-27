import { describe, it, expect } from 'vitest';
import { almanacIconType, chipIconType } from '../utils/almanacIcons.js';
import { TOPIC_ICON_TYPES } from '../components/map/TopicIcon.jsx';
import { FILTER_CHIPS } from '../utils/comingUpFeed.js';
import { ALMANAC_TYPES_BY_TOPIC } from '../utils/fourDayTiles.js';

// The wire types ComingUpAssembler serves (TYPE_*), held as a literal on purpose: a new backend type must be added
// here by hand, as TopicIcon.test.jsx does for the hot-topic types.
const WIRE_TYPES = [
  'spring-tide', 'king-tide', 'meteor', 'supermoon', 'equinox', 'solstice', 'nlc-season', 'eclipse', 'lunar-eclipse',
];
const SERVED_FAMILIES = ['coastal', 'night-sky', 'sun-moon', 'eclipse'];

describe('almanacIconType', () => {
  it.each([
    ['spring-tide', 'SPRING_TIDE'],
    ['king-tide', 'KING_TIDE'],
    ['meteor', 'METEOR'],
    ['supermoon', 'SUPERMOON'],
    ['equinox', 'EQUINOX'],
    ['solstice', 'EQUINOX'],
    ['nlc-season', 'NLC'],
    ['eclipse', 'ECLIPSE'],
    ['lunar-eclipse', 'LUNAR_ECLIPSE'],
  ])('maps the wire type %s to %s', (type, icon) => {
    expect(almanacIconType({ type })).toBe(icon);
  });

  it('prefers the type over the family', () => {
    expect(almanacIconType({ type: 'supermoon', family: 'sun-moon' })).toBe('SUPERMOON');
    expect(almanacIconType({ type: 'king-tide', family: 'coastal' })).toBe('KING_TIDE');
  });

  it.each([
    ['coastal', 'SPRING_TIDE'],
    ['night-sky', 'METEOR'],
    ['sun-moon', 'SUPERMOON'],
    ['eclipse', 'ECLIPSE'],
  ])('falls back to the family %s when the type maps to nothing', (family, icon) => {
    expect(almanacIconType({ family })).toBe(icon);
    expect(almanacIconType({ type: 'a-new-type', family })).toBe(icon);
  });

  it('gives a warning no icon, whatever its type, so it keeps its own tile', () => {
    expect(almanacIconType({ type: 'weather-warning', family: 'warning' })).toBeNull();
    expect(almanacIconType({ type: 'supermoon', family: 'warning' })).toBeNull();
    expect(almanacIconType({ type: 'weather-warning' })).toBeNull();
  });

  it('returns null for an unknown, empty or missing key', () => {
    expect(almanacIconType({ type: 'x', family: 'y' })).toBeNull();
    expect(almanacIconType({ family: 'aurora' })).toBeNull();
    expect(almanacIconType({})).toBeNull();
    expect(almanacIconType(null)).toBeNull();
    expect(almanacIconType(undefined)).toBeNull();
  });

  it('does not read inherited object keys as types or families', () => {
    expect(almanacIconType({ type: 'constructor', family: 'toString' })).toBeNull();
    expect(almanacIconType({ type: '__proto__' })).toBeNull();
  });

  it('draws a real TopicIcon for every served wire type and family', () => {
    for (const type of WIRE_TYPES) {
      expect(TOPIC_ICON_TYPES, type).toContain(almanacIconType({ type }));
    }
    for (const family of SERVED_FAMILIES) {
      expect(TOPIC_ICON_TYPES, family).toContain(almanacIconType({ family }));
    }
  });

  it('agrees with the topic to almanac map: a wire type that maps to a topic gets that topic\'s icon or a tide icon', () => {
    for (const [topic, wires] of Object.entries(ALMANAC_TYPES_BY_TOPIC)) {
      for (const wire of wires) {
        const icon = almanacIconType({ type: wire });
        expect(icon, `${topic} / ${wire}`).not.toBeNull();
        if (topic !== 'KING_TIDE' && topic !== 'SPRING_TIDE') expect(icon).toBe(topic);
      }
    }
  });
});

describe('chipIconType', () => {
  it.each([
    ['coastal', 'SPRING_TIDE'],
    ['night-sky', 'METEOR'],
    ['sun-moon', 'SUPERMOON'],
    ['air-dust', 'DUST'],
  ])('maps the chip %s to %s', (id, icon) => {
    expect(chipIconType(id)).toBe(icon);
  });

  it('gives All and unknown ids none', () => {
    expect(chipIconType('all')).toBeNull();
    expect(chipIconType('nope')).toBeNull();
    expect(chipIconType(undefined)).toBeNull();
    expect(chipIconType('constructor')).toBeNull();
  });

  it('covers every live filter chip except All, with a real TopicIcon', () => {
    for (const chip of FILTER_CHIPS) {
      if (chip.id === 'all') continue;
      expect(TOPIC_ICON_TYPES, chip.id).toContain(chipIconType(chip.id));
    }
  });
});
