import { describe, it, expect } from 'vitest';
import { buildGlanceLanes } from '../utils/fourDayTiles.js';
import { buildFourDayTiles } from './topicHost.js';

/**
 * Orderings and whole shapes of the four-day tiles that the other suites only sample: which key wins a tap, which
 * window the Map door takes, chip order across a day, and the key order of a chip and a lane. TODAY is Sat 24 Oct.
 */
const TODAY = '2026-10-24';
const SUN = '2026-10-25';
const topic = (type, date, eventType, over = {}) => ({ type, label: type, date, eventType, ...over });
const chipsOn = (hotTopics, args = {}) => buildFourDayTiles({ todayStr: TODAY, hotTopics, ...args })
  .days.find((d) => d.date === SUN).chips;

describe('a chip with several records', () => {
  it('taps the first openable window in served order', () => {
    const [chip] = chipsOn([topic('MIST', SUN, 'SUNSET'), topic('MIST', SUN, 'SUNRISE')],
      { openableKeys: [`${SUN}:SUNRISE`, `${SUN}:SUNSET`] });
    expect(chip.target).toBe(`${SUN}:SUNSET`);
  });

  it('takes the Map door window from the topic that supplied the glance, not from the first', () => {
    const [chip] = chipsOn([topic('MIST', SUN, 'SUNRISE'),
      topic('MIST', SUN, 'SUNSET', { glance: { weather: true, value: 'v' } })]);
    expect(chip.mapDoor).toStrictEqual({ date: SUN, eventType: 'SUNSET' });
    expect(Object.keys(chip)).toEqual(['key', 'type', 'name', 'colour', 'value', 'badge', 'night',
      'order', 'memberNames', 'tapType', 'eventId', 'topicDate',
      'showerName', 'runStart', 'runEnd', 'coversDay', 'events', 'jump', 'mapDoor',
      'target']);
  });

  it('has no Map door for a weather chip when the date has no forecast, or there is no door', () => {
    const wx = [topic('MIST', SUN, 'SUNSET', { glance: { weather: true } })];
    expect(chipsOn(wx, { forecastDates: [TODAY] })[0].mapDoor).toBeNull();
    expect(chipsOn(wx, { hasMapDoor: false })[0].mapDoor).toBeNull();
    expect(chipsOn(wx, { forecastDates: [SUN] })[0].mapDoor).not.toBeNull();
  });
});

describe('order across a day', () => {
  it('keeps served first-seen type order, each topic counted once', () => {
    const chips = chipsOn([
      topic('DUST', SUN, 'SUNSET', { glance: { weather: true } }),
      topic('METEOR', SUN, 'SUNSET'), topic('MIST', SUN, 'SUNSET'), topic('METEOR', SUN, 'SUNRISE'),
    ]);
    expect(chips.map((c) => c.type)).toEqual(['DUST', 'METEOR', 'MIST']);
    expect(chips[1].events).toEqual(['SUNRISE', 'SUNSET']);
  });
});

describe('lanes', () => {
  it('builds a lane with its keys in order, not yet on a row', () => {
    const { days } = buildFourDayTiles({ todayStr: TODAY, hotTopics: [topic('MIST', SUN, 'SUNSET')] });
    const columns = days.map((d) => ({ date: d.date, live: true }));
    const [lane] = buildGlanceLanes(days, columns, [topic('MIST', SUN, 'SUNSET')]);
    expect(Object.keys(lane)).toEqual(['key', 'type', 'tapType', 'topicDate', 'showerName',
      'memberNames', 'night', 'name', 'colour', 'startCol',
      'endCol', 'detail', 'detailDate', 'peak', 'startsBefore', 'endsAfter', 'dates', 'jump', 'mapDoor', 'target',
      'order', 'row']);
    expect(lane.row).toBe(0);
  });
});
