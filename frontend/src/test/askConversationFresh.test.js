import { describe, it, expect, beforeEach, vi } from 'vitest';

// Loaded afresh in each test so the module-level tables and the summary regex are evaluated during a test.
let ACTION;
let INITIAL_CONVERSATION;
let threadForWire;
let normaliseWarnings;

beforeEach(async () => {
  vi.resetModules();
  ({ ACTION, INITIAL_CONVERSATION, threadForWire, normaliseWarnings } = await import('../utils/askConversation.js'));
});

const exchange = (summary) => ({
  question: 'Where tonight?', summary, picks: [], events: [], generatedAt: '2026-08-06T12:00:00Z', ready: false,
});

const wireSummaryOf = (summary) => threadForWire([exchange(summary)])[0].summary;

describe('askConversation — the action names and the empty conversation', () => {
  it('names every action by its own string', () => {
    expect(ACTION).toEqual({
      ASK_SENT: 'ASK_SENT',
      READY_OPENED: 'READY_OPENED',
      ANSWERED: 'ANSWERED',
      FAILED: 'FAILED',
      REFUSED: 'REFUSED',
      CLEARED: 'CLEARED',
      THREAD_RESET: 'THREAD_RESET',
      PICK_SELECTED: 'PICK_SELECTED',
      PLAN_OPENED: 'PLAN_OPENED',
      PLAN_LEFT: 'PLAN_LEFT',
    });
  });

  it('starts with nothing asked, no callout, nothing restored and an empty thread', () => {
    expect(INITIAL_CONVERSATION).toEqual({
      phase: 'empty',
      kind: null,
      question: '',
      answer: null,
      asked: null,
      busyRunLabel: null,
      selectedPick: null,
      selectionNonce: 0,
      selectionCallout: false,
      planPick: null,
      error: null,
      inputError: null,
      restored: false,
      settled: null,
      thread: [],
      askedQuestions: [],
      resetReason: null,
    });
    expect(Object.isFrozen(INITIAL_CONVERSATION.thread)).toBe(true);
  });
});

describe('threadForWire — what the server refuses in an earlier summary', () => {
  it('sends a plain summary, stars and punctuation as written', () => {
    expect(wireSummaryOf('Best at Bamburgh, 4★ — clear until 21:00…')).toBe('Best at Bamburgh, 4★ — clear until 21:00…');
  });

  it('removes emoji, whether pictographic or presented as emoji', () => {
    expect(wireSummaryOf('Clear 😀 sky ☀️ tonight')).toBe('Clear sky tonight');
  });

  it('removes a flag, which is two regional indicators', () => {
    expect(wireSummaryOf('Skye \u{1F1EC}\u{1F1E7} tonight')).toBe('Skye tonight');
  });

  it('removes control characters', () => {
    expect(wireSummaryOf('Clear\u0007 sky')).toBe('Clear sky');
  });

  it('removes format characters such as a zero-width space', () => {
    expect(wireSummaryOf('Clear​sky')).toBe('Clearsky');
  });

  it('removes a combining mark that has no precomposed letter', () => {
    expect(wireSummaryOf('x́y')).toBe('xy');
  });

  it('keeps a precomposed accented letter, normalised to NFC', () => {
    expect(wireSummaryOf('Café view')).toBe('Café view');
  });
});

describe('normaliseWarnings — a body that is missing its own words', () => {
  const item = { id: 'w1', level: 'YELLOW' };

  it('drops an item whose id or level is not a string', () => {
    const out = normaliseWarnings({ items: [{ id: 7, level: 'YELLOW' }, { id: 'w2', level: 3 }, item] });
    expect(out.items.map((w) => w.warningId)).toEqual(['w1']);
  });

  it('drops an item that is not an object at all, whatever it is', () => {
    const out = normaliseWarnings({ items: [undefined, null, 'w9', 4, item] });
    expect(out.items.map((w) => w.warningId)).toEqual(['w1']);
  });

  it('keeps a headline only when it is a non-blank string', () => {
    const out = normaliseWarnings({
      items: [
        { ...item, id: 'a', headline: 'Fog' },
        { ...item, id: 'b', headline: '   ' },
        { ...item, id: 'c', headline: null },
        { ...item, id: 'd', headline: 12 },
      ],
    });
    expect(out.items.map((w) => w.headline)).toEqual(['Fog', null, null, null]);
  });

  it('falls back to the configured attribution and link when the body has none, or an empty one', async () => {
    const { defaultAttribution, DEFAULT_MET_OFFICE_URL } = await import('../utils/warnings.js');
    const missing = normaliseWarnings({ items: [item] });
    expect(missing.attribution).toBe(defaultAttribution());
    expect(missing.url).toBe(DEFAULT_MET_OFFICE_URL);
    const empty = normaliseWarnings({ items: [item], attribution: '', url: '' });
    expect(empty.attribution).toBe(defaultAttribution());
    expect(empty.url).toBe(DEFAULT_MET_OFFICE_URL);
  });

  it('reads the checked-at time only when it is a non-empty string', () => {
    expect(normaliseWarnings({ items: [item], checkedAt: '2026-08-06T10:00:00Z' }).checkedAt).toBe('2026-08-06T10:00:00Z');
    expect(normaliseWarnings({ items: [item], checkedAt: '' }).checkedAt).toBeNull();
    expect(normaliseWarnings({ items: [item], checkedAt: 5 }).checkedAt).toBeNull();
  });
});
