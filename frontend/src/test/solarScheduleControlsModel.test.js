import { describe, it, expect } from 'vitest';
import {
  cronErrorFor,
  cronNeedsSave,
  errorMessage,
  isEditChanged,
  partialSaveMessage,
  ruleNeedsSave,
  storedOffsetOf,
  switchAfterText,
  switchBeforeText,
  switchRequestBody,
} from '../components/solarScheduleControlsModel.js';

const NOW = Date.parse('2026-06-18T00:00:00Z');
const preview = (extra = {}) => ({
  solarEvent: 'SUNRISE',
  offsetMinutes: 60,
  today: { fireInstant: '2026-06-18T03:00:00Z' },
  tomorrow: { fireInstant: '2026-06-19T03:00:00Z' },
  ...extra,
});
const base = { toCron: false, check: { ok: true, value: 60 }, previewJob: preview(), event: 'SUNRISE', openedAt: NOW, cronWords: '' };

describe('errorMessage', () => {
  it('returns the server sentence when the response carries one', () => {
    expect(errorMessage({ response: { data: { error: 'Bad cron' } } }, 'fallback')).toBe('Bad cron');
  });
  it('returns the fallback when there is no response', () => {
    expect(errorMessage(new Error('x'), 'fallback')).toBe('fallback');
  });
  it('returns the fallback when the response has no data', () => {
    expect(errorMessage({ response: {} }, 'fallback')).toBe('fallback');
  });
  it('returns the fallback for a null error', () => {
    expect(errorMessage(null, 'fallback')).toBe('fallback');
  });
});

describe('switchBeforeText', () => {
  it('formats a scheduled instant in UK time', () => {
    expect(switchBeforeText('2026-06-18T04:30:00Z')).toBe('Thu 18 Jun 05:30 UK');
  });
  it('says not scheduled when there is none', () => {
    expect(switchBeforeText(undefined)).toBe('not scheduled');
  });
});

describe('switchAfterText', () => {
  it('quotes the stored cron words when switching back to a fixed time', () => {
    expect(switchAfterText({ ...base, toCron: true, cronWords: 'daily at 06:00' })).toBe(
      'daily at 06:00 (the stored cron, UK time)',
    );
  });
  it('uses the stand-in words when switching back with no cron words', () => {
    expect(switchAfterText({ ...base, toCron: true })).toBe('the stored cron time (the stored cron, UK time)');
  });
  it('asks for a valid offset when the offset is invalid', () => {
    expect(switchAfterText({ ...base, check: { ok: false, message: 'm' } })).toBe(
      'Enter a valid offset (0–720 minutes).',
    );
  });
  it('quotes the next solar fire and the rule when the rule is the preview\'s own', () => {
    expect(switchAfterText(base)).toBe('Thu 18 Jun 04:00 UK, then 1 h before sunrise every day');
  });
  it('says the fire cannot be previewed when neither day offers one', () => {
    expect(switchAfterText({ ...base, previewJob: preview({ today: null, tomorrow: null }) })).toBe(
      'cannot be previewed (the calculation falls back to the stored cron)',
    );
  });
  it('quotes the cron with its reason and the next solar fire when today falls back', () => {
    const previewJob = preview({ today: { fallback: true, fallbackReason: 'polar' } });
    expect(switchAfterText({ ...base, previewJob, cronWords: 'daily at 06:00' })).toBe(
      'Today falls back to the stored cron (polar): daily at 06:00; then Fri 19 Jun 04:00 UK, 1 h before sunrise every day',
    );
  });
  it('omits the reason and the following fire when today falls back with nothing after it', () => {
    const previewJob = preview({ today: { fallback: true }, tomorrow: null });
    expect(switchAfterText({ ...base, previewJob })).toBe(
      'Today falls back to the stored cron: the stored cron time',
    );
  });
  it('says the rule is not previewed when the event differs from the preview', () => {
    expect(switchAfterText({ ...base, event: 'SUNSET' })).toBe('1 h before sunset: not previewed for an edited rule');
  });
  it('says the rule is not previewed when the offset differs from the preview', () => {
    expect(switchAfterText({ ...base, check: { ok: true, value: 30 } })).toBe(
      '30 min before sunrise: not previewed for an edited rule',
    );
  });
  it('says the rule is not previewed when there is no preview', () => {
    expect(switchAfterText({ ...base, previewJob: null })).toBe('1 h before sunrise: not previewed for an edited rule');
  });
});

describe('switchRequestBody', () => {
  it('sends the CRON type alone when switching back', () => {
    expect(switchRequestBody(true, 'SUNSET', { value: 5 })).toEqual({ scheduleType: 'CRON' });
  });
  it('sends the event and offset when switching to sun-relative', () => {
    expect(switchRequestBody(false, 'SUNSET', { value: 5 })).toEqual({
      scheduleType: 'SOLAR_OFFSET',
      solarEvent: 'SUNSET',
      solarOffsetMinutes: 5,
    });
  });
});

describe('storedOffsetOf', () => {
  it('returns a finite stored offset, zero included', () => {
    expect(storedOffsetOf({ solarOffsetMinutes: 0 })).toBe(0);
  });
  it('returns null when none is stored', () => {
    expect(storedOffsetOf({})).toBeNull();
  });
  it('returns null for a non-number', () => {
    expect(storedOffsetOf({ solarOffsetMinutes: '60' })).toBeNull();
  });
});

describe('cronErrorFor', () => {
  it('rejects a blank cron', () => {
    expect(cronErrorFor('   ')).toBe('Enter the fallback cron; it cannot be blank.');
  });
  it('accepts a non-blank cron', () => {
    expect(cronErrorFor('0 0 6 * * *')).toBeNull();
  });
});

describe('isEditChanged', () => {
  const job = { solarEvent: 'SUNRISE', cronExpression: '0 0 6 * * *' };
  it('is false when nothing differs, ignoring cron padding', () => {
    expect(isEditChanged(job, 'SUNRISE', 60, 60, ' 0 0 6 * * * ')).toBe(false);
  });
  it('is true when the event differs', () => {
    expect(isEditChanged(job, 'SUNSET', 60, 60, '0 0 6 * * *')).toBe(true);
  });
  it('is true when the offset differs', () => {
    expect(isEditChanged(job, 'SUNRISE', 61, 60, '0 0 6 * * *')).toBe(true);
  });
  it('is true when the cron differs', () => {
    expect(isEditChanged(job, 'SUNRISE', 60, 60, '0 0 7 * * *')).toBe(true);
  });
});

describe('cronNeedsSave', () => {
  it('is true when the trimmed cron differs', () => {
    expect(cronNeedsSave({ cronExpression: 'a' }, 'b')).toBe(true);
  });
  it('is false when only padding differs', () => {
    expect(cronNeedsSave({ cronExpression: 'a' }, ' a ')).toBe(false);
  });
});

describe('ruleNeedsSave', () => {
  const job = { solarEvent: 'SUNRISE', solarOffsetMinutes: 60 };
  it('is false when event and offset match', () => {
    expect(ruleNeedsSave(job, 'SUNRISE', { value: 60 })).toBe(false);
  });
  it('is true when the event differs', () => {
    expect(ruleNeedsSave(job, 'SUNSET', { value: 60 })).toBe(true);
  });
  it('is true when the offset differs', () => {
    expect(ruleNeedsSave(job, 'SUNRISE', { value: 61 })).toBe(true);
  });
});

describe('partialSaveMessage', () => {
  it('prefixes the server sentence', () => {
    expect(partialSaveMessage('nope')).toBe(
      'The fallback cron was saved, but the sun-relative rule was not: nope',
    );
  });
});
