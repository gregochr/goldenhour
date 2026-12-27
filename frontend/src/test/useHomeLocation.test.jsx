import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import useHomeLocation from '../hooks/useHomeLocation.js';
import { lookupPostcode, reverseLookupPostcode } from '../api/settingsApi';

vi.mock('../api/settingsApi', () => ({ lookupPostcode: vi.fn(), reverseLookupPostcode: vi.fn() }));

const FOUND = { postcode: 'NE61 1AA', placeName: 'Morpeth', latitude: 55.17, longitude: -1.69 };

beforeEach(() => { lookupPostcode.mockReset(); reverseLookupPostcode.mockReset(); });
afterEach(() => { delete navigator.geolocation; });

const draw = ({ updated = { homePostcode: 'NE61 1AA' }, onHomeSaved = vi.fn() } = {}) => {
  const props = {
    homeWrites: { saveNewHome: vi.fn().mockResolvedValue(updated) },
    setSettings: vi.fn(),
    setRadiusError: vi.fn(),
    setDriveTimesPostcode: vi.fn(),
    setFocusRequest: vi.fn(),
    onHomeSaved,
  };
  return { ...renderHook(() => useHomeLocation(props)), ...props };
};
/** A browser that answers with a fix, and a server that finds `FOUND` there. */
const installFix = () => {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 1, longitude: 2 } }) },
  });
  reverseLookupPostcode.mockResolvedValue(FOUND);
};
const run = (fn) => act(async () => { await fn(); });
const type = (result, value) => act(() => { result.current.setPostcode(value); });
const lookUp = async (result, value = 'NE61 1AA') => {
  lookupPostcode.mockResolvedValue(FOUND);
  type(result, value);
  await run(() => result.current.handleLookup());
};

describe('useHomeLocation', () => {
  it('starts empty and idle', () => {
    const { result } = draw();
    expect(result.current).toMatchObject({
      postcode: '', lookupResult: null, lookupError: null, shownError: null,
      lookingUp: false, saving: false, failedSave: null, canLocate: false,
    });
  });

  it('looks up on Enter and on no other key', async () => {
    lookupPostcode.mockResolvedValue(FOUND);
    const { result } = draw();
    type(result, 'NE61 1AA');
    await run(() => result.current.handleKeyDown({ key: 'Tab' }));
    expect(lookupPostcode).not.toHaveBeenCalled();
    await run(() => result.current.handleKeyDown({ key: 'Enter' }));
    expect(result.current.lookupResult).toBe(FOUND);
  });

  it('looks up nothing for an empty field, and one at a time', async () => {
    lookupPostcode.mockReturnValue(new Promise(() => {}));
    const { result } = draw();
    await run(() => result.current.handleLookup());
    expect(lookupPostcode).not.toHaveBeenCalled();
    type(result, 'NE61 1AA');
    act(() => { void result.current.handleLookup(); });
    act(() => { void result.current.handleLookup(); });
    expect(lookupPostcode).toHaveBeenCalledTimes(1);
    expect(result.current.lookingUp).toBe(true);
  });

  it('asks for no location while a lookup is out, and drops one a lookup overtakes', async () => {
    let answer;
    const getCurrentPosition = vi.fn((ok) => { answer = () => ok({ coords: { latitude: 1, longitude: 2 } }); });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    reverseLookupPostcode.mockRejectedValue({ response: { status: 400 } });
    lookupPostcode.mockResolvedValue(FOUND);
    const { result } = draw();
    act(() => { void result.current.handleLocate(); });
    type(result, 'NE61 1AA');
    await run(() => result.current.handleLookup());
    await run(() => answer());
    expect(result.current).toMatchObject({ lookupResult: FOUND, shownError: null, postcode: 'NE61 1AA' });

    lookupPostcode.mockReturnValue(new Promise(() => {}));
    act(() => { void result.current.handleLookup(); });
    await run(() => result.current.handleLocate());
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a refused', { response: { status: 400 } }, 'Invalid postcode', 'Invalid postcode'],
    ['an unanswered', new Error('down'), "Couldn't look that up. Try again.", null],
  ])('says %s lookup, marking the field only for a refusal', async (_kind, failure, shownError, lookupError) => {
    lookupPostcode.mockRejectedValue(failure);
    const { result } = draw();
    type(result, 'NOPE');
    await run(() => result.current.handleLookup());
    expect(result.current).toMatchObject({ shownError, lookupError, lookupResult: null, lookingUp: false });
  });

  it('saves what was found: settles the radius error, forgets an unmeasured home, reports and lands', async () => {
    const view = draw();
    await lookUp(view.result);
    await run(() => view.result.current.handleSave());

    const saved = { homePostcode: 'NE61 1AA', homePlaceName: 'Morpeth' };
    expect(view.homeWrites.saveNewHome).toHaveBeenCalledExactlyOnceWith(FOUND);
    expect(view.setRadiusError).toHaveBeenCalledExactlyOnceWith(false);
    expect(view.setSettings).toHaveBeenCalledExactlyOnceWith(saved);
    expect(view.setDriveTimesPostcode).toHaveBeenCalledExactlyOnceWith(null);
    expect(view.onHomeSaved).toHaveBeenCalledExactlyOnceWith(saved);
    const [landing] = view.setFocusRequest.mock.lastCall;
    expect(landing).toHaveLength(2);
    expect(landing[0]).toBe(view.result.current.homeLineRef);
    expect(landing[1]).toBe(view.result.current.postcodeRef);
    expect(view.result.current.lookupResult).toBeNull();
  });

  it.each([
    ['a typed lookup', (result) => lookUp(result)],
    ['a located one', (result) => run(() => result.current.handleLocate())],
  ])('asks for Save, then the field, when %s replaces the line that has focus', async (_way, ask) => {
    installFix();
    const view = draw();
    const line = document.body.appendChild(document.createElement('p'));
    line.tabIndex = -1;
    view.result.current.homeLineRef.current = line;
    line.focus();

    await ask(view.result);

    expect(view.setFocusRequest).toHaveBeenCalledExactlyOnceWith([
      view.result.current.saveButtonRef, view.result.current.postcodeRef,
    ]);
    line.remove();
  });

  it('keeps the drive times of an answer that still carries their stamp, with no one to tell', async () => {
    const view = draw({
      updated: { homePostcode: 'NE61 1AA', driveTimesCalculatedAt: 'stamp' }, onHomeSaved: undefined,
    });
    await lookUp(view.result);
    await run(() => view.result.current.handleSave());
    expect(view.setDriveTimesPostcode).not.toHaveBeenCalled();
    expect(view.result.current.failedSave).toBeNull();
  });

  it('keeps the result, marked, when the save fails', async () => {
    const view = draw();
    view.homeWrites.saveNewHome.mockRejectedValue(new Error('down'));
    await lookUp(view.result);
    await run(() => view.result.current.handleSave());
    expect(view.result.current).toMatchObject({ failedSave: FOUND, lookupResult: FOUND, saving: false });
    expect(view.setRadiusError).not.toHaveBeenCalled();
    expect(view.setFocusRequest).not.toHaveBeenCalled();
  });

  it('keeps the place name the save itself answers with', async () => {
    const view = draw({ updated: { homePostcode: 'NE61 1AA', homePlaceName: 'Served' } });
    await lookUp(view.result);
    await run(() => view.result.current.handleSave());
    expect(view.setSettings).toHaveBeenCalledExactlyOnceWith({ homePostcode: 'NE61 1AA', homePlaceName: 'Served' });
  });

  it('saves nothing with nothing found', async () => {
    const view = draw();
    await run(() => view.result.current.handleSave());
    expect(view.homeWrites.saveNewHome).not.toHaveBeenCalled();
  });

  it('lands a located postcode in the field, and shows a location failure, keeping the last result', async () => {
    installFix();
    const { result } = draw();
    expect(result.current.canLocate).toBe(true);
    await run(() => result.current.handleLocate());
    expect(result.current).toMatchObject({ postcode: 'NE61 1AA', lookupResult: FOUND, locating: false });

    reverseLookupPostcode.mockRejectedValue({ response: { status: 400 } });
    await run(() => result.current.handleLocate());
    expect(result.current.shownError).toBe("We couldn't find a UK postcode for your location.");
    expect(result.current.lookupResult).toBe(FOUND);
  });
});
