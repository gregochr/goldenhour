import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UserSettingsModal from '../components/UserSettingsModal.jsx';
import {
  getSettings, lookupPostcode, saveHome, reverseLookupPostcode,
} from '../api/settingsApi';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
vi.mock('../api/settingsApi', () => ({
  getSettings: vi.fn(),
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  refreshDriveTimes: vi.fn(),
  reverseLookupPostcode: vi.fn(),
}));
vi.mock('../api/accountApi', () => ({ deleteAccount: vi.fn() }));
vi.mock('../api/subRegionApi.js', () => ({
  getSubRegions: vi.fn().mockResolvedValue({
    enforced: false, limit: 3, picks: [], options: [], suggested: [], status: 'FIRST_CHOICE',
  }),
  saveSubRegions: vi.fn(),
}));

const MORPETH = { postcode: 'NE61 1AA', placeName: 'Morpeth, Northumberland', latitude: 55.17, longitude: -1.69 };
const DURHAM = { postcode: 'DH1 3SS', placeName: 'Durham, County Durham', latitude: 54.776, longitude: -1.575 };
const FIX = { coords: { latitude: 54.776, longitude: -1.575 } };
const HOME = {
  username: 'alice', role: 'PRO_USER', homePostcode: 'EH1 1BB', homePlaceName: 'Edinburgh',
  driveTimesCalculatedAt: null,
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A browser whose every position request is kept, to be answered by hand. */
function heldGeolocation() {
  const requests = [];
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: vi.fn((ok, fail) => requests.push({ ok, fail })) },
  });
  return requests;
}

/** A lookup held open for each call, in the order asked. */
function heldLookups() {
  const asked = [];
  lookupPostcode.mockImplementation(() => {
    const request = deferred();
    asked.push(request);
    return request.promise;
  });
  return asked;
}

const el = (name) => screen.getByTestId(`settings-${name}`);
const gone = (name) => expect(screen.queryByTestId(`settings-${name}`)).toBeNull();
const field = () => el('postcode-input');
const link = () => el('use-location');
const land = async (settle) => { await act(async () => { settle(); }); };

/** The dialog open on a saved home, with a browser that can be asked for a position. */
const open = async () => {
  const user = userEvent.setup();
  const view = render(<UserSettingsModal onClose={vi.fn()} />);
  await screen.findByTestId('settings-postcode-input');
  return { user, ...view };
};

const retype = async (user, text) => {
  await user.clear(field());
  await user.type(field(), text);
};

const lookUp = async (user, text) => {
  await retype(user, text);
  await user.click(el('lookup-btn'));
};

/** A typed lookup answered with Morpeth, so its result and Save are on screen. */
const found = async (user) => {
  lookupPostcode.mockResolvedValue(MORPETH);
  await lookUp(user, 'NE61 1AA');
};

describe('UserSettingsModal home location: what a late press or a late answer can do', () => {
  let positions;

  beforeEach(() => {
    vi.clearAllMocks();
    getSettings.mockResolvedValue(HOME);
    reverseLookupPostcode.mockResolvedValue(DURHAM);
    positions = heldGeolocation();
  });

  afterEach(() => {
    delete navigator.geolocation;
  });

  describe('a location request the reader has moved on from', () => {
    it('typing ends it at once, and sends no position', async () => {
      const { user } = await open();
      await user.click(link());
      expect(link()).toHaveTextContent('Locating…');

      await retype(user, 'ZZ1 1ZZ');

      expect(link()).toHaveTextContent('Use my location');
      expect(link()).not.toHaveAttribute('aria-disabled');
      await land(() => positions[0].ok(FIX));
      expect(reverseLookupPostcode).not.toHaveBeenCalled();
      expect(field()).toHaveValue('ZZ1 1ZZ');
      gone('lookup-result');
    });

    it('typing drops the answer of a position already sent', async () => {
      const reverse = deferred();
      reverseLookupPostcode.mockReturnValue(reverse.promise);
      const { user } = await open();
      await user.click(link());
      await land(() => positions[0].ok(FIX));

      await retype(user, 'ZZ1 1ZZ');
      await land(() => reverse.resolve(DURHAM));

      expect(field()).toHaveValue('ZZ1 1ZZ');
      gone('lookup-result');
      gone('lookup-error');
    });

    it('a typed lookup ends it', async () => {
      const { user } = await open();
      await user.click(link());
      lookupPostcode.mockReturnValue(deferred().promise);

      await user.click(el('lookup-btn'));

      expect(link()).toHaveTextContent('Use my location');
      await land(() => positions[0].ok(FIX));
      expect(reverseLookupPostcode).not.toHaveBeenCalled();
    });

    it('a save ends it', async () => {
      saveHome.mockReturnValue(deferred().promise);
      const { user } = await open();
      await found(user);
      await user.click(link());

      await user.click(el('save-home-btn'));

      expect(link()).toHaveTextContent('Use my location');
      await land(() => positions[0].ok(FIX));
      expect(reverseLookupPostcode).not.toHaveBeenCalled();
    });

    it('leaving Settings ends it, and sends no position', async () => {
      const { user, unmount } = await open();
      await user.click(link());

      unmount();
      await land(() => positions[0].ok(FIX));

      expect(reverseLookupPostcode).not.toHaveBeenCalled();
    });
  });

  describe('a lookup about text the reader has changed', () => {
    it.each([
      ['found', (request) => request.resolve(MORPETH)],
      ['not found', (request) => request.reject(new Error('400'))],
    ])('ignores the answer: %s', async (_name, settle) => {
      const asked = heldLookups();
      const { user } = await open();
      await lookUp(user, 'NE61 1AA');

      await retype(user, 'ZZ1 1ZZ');
      await land(() => settle(asked[0]));

      gone('lookup-result');
      gone('lookup-error');
      expect(field()).not.toHaveAttribute('aria-invalid');
      expect(el('lookup-btn')).toHaveTextContent('Look up');
    });

    it('holds Look up only for the text being asked about, and sends that text once', async () => {
      heldLookups();
      const { user } = await open();
      await lookUp(user, 'NE61 1AA');

      await retype(user, 'ZZ1 1ZZ');
      expect(el('lookup-btn')).not.toHaveAttribute('aria-disabled');
      expect(link()).not.toHaveAttribute('aria-disabled');
      await retype(user, 'NE61 1AA');

      expect(el('lookup-btn')).toHaveTextContent('Looking up…');
      await user.type(field(), '{Enter}');
      expect(lookupPostcode).toHaveBeenCalledTimes(1);
    });

    it('looks different text up at once, and only the newest ends the busy state', async () => {
      const asked = heldLookups();
      const { user } = await open();
      await lookUp(user, 'ZZ1 1ZZ');
      await lookUp(user, 'NE61 1AA');
      expect(asked).toHaveLength(2);

      await land(() => asked[0].reject(new Error('400')));

      expect(el('lookup-btn')).toHaveTextContent('Looking up…');
      gone('lookup-error');
      await land(() => asked[1].resolve(MORPETH));
      expect(el('lookup-result')).toHaveTextContent('Morpeth');
      expect(el('lookup-btn')).toHaveTextContent('Look up');
    });

    it('ignores a replaced answer even when the same text has been asked again', async () => {
      const asked = heldLookups();
      const { user } = await open();
      await lookUp(user, 'NE61 1AA');
      await lookUp(user, 'ZZ1 1ZZ');
      await lookUp(user, 'NE61 1AA');
      expect(asked).toHaveLength(3);

      await land(() => asked[0].resolve(DURHAM));

      gone('lookup-result');
      expect(el('lookup-btn')).toHaveTextContent('Looking up…');
      await land(() => asked[2].resolve(MORPETH));
      expect(el('lookup-result')).toHaveTextContent('Morpeth');
    });

    it('ends the busy state of a lookup whose answer lands while the field says something else', async () => {
      const asked = heldLookups();
      const { user } = await open();
      await lookUp(user, 'NE61 1AA');
      await retype(user, 'ZZ1 1ZZ');
      await land(() => asked[0].resolve(MORPETH));

      await retype(user, 'NE61 1AA');

      expect(el('lookup-btn')).toHaveTextContent('Look up');
      expect(el('lookup-btn')).not.toHaveAttribute('aria-disabled');
      await user.click(el('lookup-btn'));
      expect(asked).toHaveLength(2);
    });

    it('keeps a located place when an older lookup of the same text answers after it', async () => {
      const asked = heldLookups();
      reverseLookupPostcode.mockResolvedValue({ ...DURHAM, postcode: MORPETH.postcode });
      const { user } = await open();
      await lookUp(user, MORPETH.postcode);
      await retype(user, 'ZZ1 1ZZ');
      await user.click(link());
      await land(() => positions[0].ok(FIX));

      await land(() => asked[0].resolve(MORPETH));

      expect(el('lookup-result')).toHaveTextContent('Durham');
    });

    it('ignores an older answer that arrives after the newer one', async () => {
      const asked = heldLookups();
      const { user } = await open();
      await lookUp(user, 'ZZ1 1ZZ');
      await lookUp(user, 'NE61 1AA');

      await land(() => asked[1].resolve(MORPETH));
      await land(() => asked[0].resolve(DURHAM));

      expect(el('lookup-result')).toHaveTextContent('Morpeth');
    });
  });

  describe('where focus is left', () => {
    const close = () => screen.getByRole('button', { name: 'Close Settings' });
    const failures = [
      ['a lookup', (user) => user.click(el('lookup-btn')), (asked) => asked[0].reject(new Error('400'))],
      ['a location request', (user) => user.click(link()), () => positions[0].fail({ code: 1 })],
    ];

    it.each(failures)('%s that fails leaves focus where the reader moved it', async (_name, press, fail) => {
      const asked = heldLookups();
      const { user } = await open();
      await press(user);
      close().focus();

      await land(() => fail(asked));

      expect(el('lookup-error')).toBeInTheDocument();
      expect(close()).toHaveFocus();
    });

    it.each([
      ['Look up', 'lookup-btn', (asked) => asked[0].reject(new Error('400'))],
      ['Use my location', 'use-location', () => positions[0].fail({ code: 1 })],
    ])('%s pressed by keyboard keeps focus while out and after it fails', async (_name, testId, fail) => {
      const asked = heldLookups();
      const { user } = await open();
      el(testId).focus();

      await user.keyboard('{Enter}');
      expect(el(testId)).toHaveFocus();
      expect(el(testId)).toBeEnabled();
      await land(() => fail(asked));

      expect(el(testId)).toHaveFocus();
    });
  });
});
