import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOPIC_ICON_TYPES } from '../components/map/TopicIcon.jsx';
import { paletteFor } from '../utils/palette.js';
import { topicStyle } from '../utils/topicPalette.js';
import {
  DAY_SCOPED_TOPIC_TYPES, REGION_SCOPED_TOPIC_TYPES, WHOLE_SKY_TOPIC_TYPES,
} from '../utils/windowFirstTopics.js';

/**
 * A hot topic's icon, colour, name and scope are client-side on purpose, so a new TopicType constant needs an
 * entry in each. This reads the backend enum and fails, naming the constant, for any table that lacks one
 * (the pattern of `evaluationModelMirror.test.js`). The frontend job runs on a backend-only edit too.
 */

// `import.meta.dirname`: an `import.meta.url` File URL is rewritten by Vite for paths outside the project root.
const ENUM_FILE = path.resolve(import.meta.dirname,
  '../../../backend/src/main/java/com/gregochr/goldenhour/model/TopicType.java');

/** Icons the client draws that are not served topic types: the big-seas chip and This week's dark-sky card. */
const CLIENT_ONLY_ICONS = ['BIG_SEAS', 'DARK_SKY'];

/** Client-only types with a palette entry of their own. */
const CLIENT_ONLY_SWATCHES = ['DARK_SKY'];

/**
 * The constants of the enum source with their anchoring rule. Every declaration up to the list's closing `;`
 * must be read, so a constant the pattern cannot parse fails the guard and is never skipped.
 */
function parseConstants(source) {
  const src = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const header = src.match(/public enum TopicType\s*\{/);
  if (!header) throw new Error('enum TopicType not found: has it been renamed or moved?');
  let rest = src.slice(header.index + header[0].length);
  const declaration = /^\s*([A-Z][A-Z0-9_]*)\s*\(([^()]*)\)\s*([,;])/;
  const constants = [];
  let terminator = ',';
  while (terminator === ',') {
    const match = rest.match(declaration);
    const anchor = match?.[2].match(/Anchor\.([A-Z_]+)/)?.[1];
    if (!anchor) throw new Error(`cannot parse constant ${constants.length + 1} of TopicType.java`);
    constants.push({ name: match[1], anchor });
    rest = rest.slice(match[0].length);
    terminator = match[3];
  }
  return constants;
}

const constants = parseConstants(readFileSync(ENUM_FILE, 'utf8'));
const names = constants.map((c) => c.name);
const sorted = (values) => [...values].sort();

describe('TopicType — the frontend mirror', () => {
  it('draws an icon for every type, and no other', () => {
    expect(sorted(TOPIC_ICON_TYPES)).toEqual(sorted([...names, ...CLIENT_ONLY_ICONS]));
  });

  it.each(['dark', 'light'])('has a %s swatch for every type, and no other', (theme) => {
    expect(sorted(Object.keys(paletteFor(theme).topicSwatch))).toEqual(sorted([...names, ...CLIENT_ONLY_SWATCHES]));
  });

  it('has a name for every type', () => {
    const unnamed = names.filter((type) => topicStyle(type, 'NO ENTRY', paletteFor('dark')).name === 'NO ENTRY');
    expect(unnamed).toEqual([]);
  });

  // `isWholeSkyTopic` fails open, so a type in neither set silently survives every away plan.
  it('classifies every type exactly once as whole-sky or region-scoped', () => {
    expect(sorted([...WHOLE_SKY_TOPIC_TYPES, ...REGION_SCOPED_TOPIC_TYPES])).toEqual(sorted(names));
  });

  // A type day-scoped on the server only would badge one window and escape the region filter on the other.
  it('day-scopes exactly the tide-anchored types', () => {
    const tides = constants.filter((c) => c.anchor === 'TIDE').map((c) => c.name);
    expect(sorted(DAY_SCOPED_TOPIC_TYPES)).toEqual(sorted(tides));
  });

  it('fails rather than passes when it cannot parse', () => {
    expect(() => parseConstants('public enum Other { A(Anchor.TIDE); }')).toThrow('not found');
    expect(() => parseConstants('public enum TopicType { A(Anchor.TIDE), B; }')).toThrow('constant 2');
  });
});
