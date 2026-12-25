import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PostcodeCapture from '../components/auth/PostcodeCapture.jsx';
import { lookupPostcode, saveHome, reverseLookupPostcode } from '../api/settingsApi.js';

vi.mock('../api/settingsApi.js', () => ({
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  reverseLookupPostcode: vi.fn(),
}));

const MORPETH = { postcode: 'NE61 1AA', placeName: 'Morpeth, Northumberland', latitude: 55.17, longitude: -1.69 };
const DURHAM = { postcode: 'DH1 3SS', placeName: 'Durham, County Durham', latitude: 54.776, longitude: -1.575 };
const FIX = { coords: { latitude: 54.776, longitude: -1.575 } };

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

const mount = (props = {}) => {
  const onSaved = vi.fn();
  render(
    <PostcodeCapture
      heading="Where's home?"
      sub="Your postcode sets your light times."
      primaryLabel="Save and continue"
      secondaryLabel="Skip for now"
      onSaved={onSaved}
      onSkip={vi.fn()}
      testIdPrefix="home"
      {...props}
    />,
  );
  return { onSaved };
};

const el = (name) => screen.getByTestId(`home-${name}`);
const gone = (name) => expect(screen.queryByTestId(`home-${name}`)).toBeNull();

const found = async (user) => {
  lookupPostcode.mockResolvedValue(MORPETH);
  await user.type(el('input'), 'NE61 1AA');
  await user.click(el('lookup'));
};

describe('PostcodeCapture: what a late press or a late answer can do', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    delete navigator.geolocation;
  });

  describe('Change while a write is out', () => {
    it('is held, keeps focus, and the save lands on the row it was pressed from', async () => {
      const user = userEvent.setup();
      const save = deferred();
      saveHome.mockReturnValue(save.promise);
      const { onSaved } = mount();
      await found(user);
      await user.click(el('primary'));

      await user.click(el('change'));

      expect(el('change')).toHaveAttribute('aria-disabled', 'true');
      expect(el('change')).toHaveClass('aria-disabled:opacity-40', 'aria-disabled:cursor-default');
      expect(el('change')).toBeEnabled();
      expect(el('change')).toHaveFocus();
      expect(el('found')).toBeInTheDocument();
      gone('input');
      await act(async () => { save.resolve({ homePlaceName: null }); });
      expect(onSaved).toHaveBeenCalledTimes(1);
      expect(el('change')).toHaveFocus();
    });

    it('leaves a failed save to say so on the same row, with focus on Save', async () => {
      const user = userEvent.setup();
      const save = deferred();
      saveHome.mockReturnValue(save.promise);
      mount();
      await found(user);
      await user.click(el('primary'));
      await user.click(el('change'));

      await act(async () => { save.reject(new Error('503')); });

      expect(el('found')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
      expect(el('primary')).toHaveFocus();
      expect(el('change')).not.toHaveAttribute('aria-disabled');
    });

    it('is held while a skip is out too', async () => {
      const user = userEvent.setup();
      const skip = deferred();
      mount({ onSkip: () => skip.promise });
      await found(user);
      await user.click(el('secondary'));

      await user.click(el('change'));

      expect(el('change')).toHaveAttribute('aria-disabled', 'true');
      gone('input');
      await act(async () => { skip.resolve(); });
    });
  });

  describe('a typed lookup ends a location request', () => {
    it('a late refusal does not replace Invalid postcode', async () => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      lookupPostcode.mockRejectedValue(new Error('400'));
      mount();
      await user.click(el('use-location'));
      await user.type(el('input'), 'zz{Enter}');

      await act(async () => { requests[0].fail({ code: 1 }); });

      expect(screen.getByRole('alert')).toHaveTextContent('Invalid postcode');
      expect(el('input')).toHaveAttribute('aria-invalid', 'true');
    });

    it('takes Locating… down at once, not when the browser gives up', async () => {
      const user = userEvent.setup();
      heldGeolocation();
      const lookup = deferred();
      lookupPostcode.mockReturnValue(lookup.promise);
      mount();
      await user.type(el('input'), 'zz');
      await user.click(el('use-location'));

      await user.click(el('lookup'));

      expect(el('use-location')).toHaveTextContent('Use my location');
      // The cancelled request is no failure: it must not pull focus to the field mid-lookup.
      expect(el('input')).not.toHaveFocus();
      await act(async () => { lookup.reject(new Error('400')); });
      expect(el('use-location')).toBeEnabled();
    });
  });

  describe('typing ends a location request', () => {
    it('a fix that arrives afterwards changes nothing and is not sent', async () => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      mount();
      await user.click(el('use-location'));
      await user.type(el('input'), 'YO1 7HH');

      expect(el('use-location')).toHaveTextContent('Use my location');
      expect(el('use-location')).toBeEnabled();
      await act(async () => { requests[0].ok(FIX); });

      expect(el('input')).toHaveValue('YO1 7HH');
      gone('found');
      gone('error');
      expect(reverseLookupPostcode).not.toHaveBeenCalled();
    });

    it('drops an answer the server was already working on', async () => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      const reverse = deferred();
      reverseLookupPostcode.mockReturnValue(reverse.promise);
      mount();
      await user.click(el('use-location'));
      await act(async () => { requests[0].ok(FIX); });
      await user.type(el('input'), 'YO1');

      await act(async () => { reverse.resolve(DURHAM); });

      expect(el('input')).toHaveValue('YO1');
      gone('found');
    });

    it('lets Use my location be pressed again, and only the new request answers', async () => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      mount();
      await user.click(el('use-location'));
      await user.type(el('input'), 'YO1');
      await user.click(el('use-location'));
      expect(el('use-location')).toHaveTextContent('Locating…');

      await act(async () => { requests[0].fail({ code: 1 }); });
      expect(el('use-location')).toHaveTextContent('Locating…');
      gone('error');

      await act(async () => { requests[1].ok(FIX); });
      expect(el('found-postcode')).toHaveTextContent('DH1 3SS');
    });
  });

  describe('an answer about text that is no longer in the field', () => {
    /** Looks up "zz", then changes the field to NE61 1AA while that lookup is out. */
    const editWhileOut = async (user) => {
      const lookup = deferred();
      lookupPostcode.mockReturnValue(lookup.promise);
      mount();
      await user.type(el('input'), 'zz');
      await user.click(el('lookup'));
      await user.clear(el('input'));
      await user.type(el('input'), 'NE61 1AA');
      return lookup;
    };

    it('does not mark the new text invalid, and Look up comes back', async () => {
      const user = userEvent.setup();
      const lookup = await editWhileOut(user);

      await act(async () => { lookup.reject(new Error('400')); });

      gone('error');
      expect(el('input')).not.toHaveAttribute('aria-invalid');
      expect(el('input')).toHaveValue('NE61 1AA');
      expect(el('input')).toHaveFocus();
      expect(el('lookup')).toHaveTextContent('Look up');
      expect(el('lookup')).toBeEnabled();
    });

    it('does not confirm the old place, and the new text can be looked up', async () => {
      const user = userEvent.setup();
      const lookup = await editWhileOut(user);

      await act(async () => { lookup.resolve(DURHAM); });

      gone('found');
      expect(el('primary')).toBeDisabled();
      expect(el('input')).toHaveValue('NE61 1AA');
      expect(el('lookup')).toHaveTextContent('Look up');
      lookupPostcode.mockResolvedValue(MORPETH);
      await user.click(el('lookup'));
      expect(lookupPostcode).toHaveBeenLastCalledWith('NE61 1AA');
      expect(el('found-postcode')).toHaveTextContent('NE61 1AA');
    });

    it('leaves focus where the reader went after editing', async () => {
      const user = userEvent.setup();
      const lookup = await editWhileOut(user);
      el('secondary').focus();

      await act(async () => { lookup.reject(new Error('400')); });

      expect(el('secondary')).toHaveFocus();
    });

    it('still counts an answer when only the spaces round the text changed', async () => {
      const user = userEvent.setup();
      const lookup = deferred();
      lookupPostcode.mockReturnValue(lookup.promise);
      mount();
      await user.type(el('input'), 'NE61 1AA{Enter}');
      await user.type(el('input'), ' ');

      await act(async () => { lookup.resolve(MORPETH); });

      expect(el('found')).toBeInTheDocument();
    });
  });

  describe('the location link and the typed lookup', () => {
    it('is not drawn under the confirmation row', async () => {
      const user = userEvent.setup();
      heldGeolocation();
      mount();

      await found(user);

      gone('use-location');
    });

    it('is held while a lookup is out', async () => {
      const user = userEvent.setup();
      heldGeolocation();
      const lookup = deferred();
      lookupPostcode.mockReturnValue(lookup.promise);
      mount();

      await user.type(el('input'), 'NE61 1AA{Enter}');

      expect(el('use-location')).toBeDisabled();
      await act(async () => { lookup.reject(new Error('400')); });
      expect(el('use-location')).toBeEnabled();
    });

    it('a retry takes the old Invalid postcode down while it is out', async () => {
      const user = userEvent.setup();
      lookupPostcode.mockRejectedValueOnce(new Error('400')).mockReturnValue(deferred().promise);
      mount();
      await user.type(el('input'), 'zz{Enter}');
      expect(el('error')).toHaveTextContent('Invalid postcode');

      await user.type(el('input'), '{Enter}');

      gone('error');
      expect(el('input')).not.toHaveAttribute('aria-invalid');
    });
  });

  describe('leaving the form while a location request is out', () => {
    it.each([['Skip for now'], ['Not now']])('%s cancels it, so the fix is never sent', async (label) => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      const skip = deferred();
      mount({ onSkip: () => skip.promise, secondaryLabel: label });
      await user.click(el('use-location'));

      await user.click(screen.getByRole('button', { name: label }));

      expect(el('use-location')).toHaveTextContent('Use my location');
      await act(async () => { requests[0].ok(FIX); });
      expect(reverseLookupPostcode).not.toHaveBeenCalled();
      gone('found');
      await act(async () => { skip.resolve(); });
    });
  });

  describe('a new lookup while an old one is out', () => {
    /** Looks up "zz", then changes the field to NE61 1AA while that lookup is out. */
    const secondText = async (user) => {
      const first = deferred();
      const second = deferred();
      lookupPostcode.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      mount();
      await user.type(el('input'), 'zz{Enter}');
      await user.clear(el('input'));
      await user.type(el('input'), 'NE61 1AA');
      return { first, second };
    };

    it('gives Look up back as soon as the text differs, and holds it again if the text returns', async () => {
      const user = userEvent.setup();
      await secondText(user);

      expect(el('lookup')).toHaveTextContent('Look up');
      expect(el('lookup')).toBeEnabled();
      await user.clear(el('input'));
      await user.type(el('input'), 'zz');
      expect(el('lookup')).toHaveTextContent('Looking up…');
      expect(el('lookup')).toBeDisabled();
    });

    it('is sent, and the old answer arriving first neither marks it nor ends its busy state', async () => {
      const user = userEvent.setup();
      const { first, second } = await secondText(user);
      await user.type(el('input'), '{Enter}');
      expect(lookupPostcode).toHaveBeenLastCalledWith('NE61 1AA');

      await act(async () => { first.reject(new Error('400')); });

      gone('error');
      expect(el('lookup')).toHaveTextContent('Looking up…');
      await act(async () => { second.resolve(MORPETH); });
      expect(el('found-postcode')).toHaveTextContent('NE61 1AA');
    });

    it('stays the answer when the old one arrives after it', async () => {
      const user = userEvent.setup();
      const { first, second } = await secondText(user);
      await user.type(el('input'), '{Enter}');

      await act(async () => { second.reject(new Error('400')); });
      await act(async () => { first.resolve(DURHAM); });

      expect(el('error')).toHaveTextContent('Invalid postcode');
      gone('found');
      expect(el('lookup')).toHaveTextContent('Look up');
    });

    it('takes nothing from a replaced lookup of the same text, asked again since', async () => {
      const user = userEvent.setup();
      const { first } = await secondText(user);
      await user.type(el('input'), '{Enter}');
      lookupPostcode.mockReturnValueOnce(deferred().promise);
      await user.clear(el('input'));
      await user.type(el('input'), 'zz{Enter}');

      await act(async () => { first.reject(new Error('400')); });

      gone('error');
      expect(el('lookup')).toHaveTextContent('Looking up…');
    });

    it('marks nothing when a lookup that Use my location replaced fails for the same postcode', async () => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      const slow = deferred();
      lookupPostcode.mockReturnValue(slow.promise);
      mount();
      await user.type(el('input'), 'DH1 3SS{Enter}');
      await user.type(el('input'), '{Backspace}');
      await user.click(el('use-location'));
      await act(async () => { requests[0].ok(FIX); });

      await act(async () => { slow.reject(new Error('timeout')); });

      expect(el('found-postcode')).toHaveTextContent('DH1 3SS');
      await user.click(el('change'));
      gone('error');
      expect(el('input')).not.toHaveAttribute('aria-invalid');
    });

    it('sends the same text only once', async () => {
      const user = userEvent.setup();
      lookupPostcode.mockReturnValue(deferred().promise);
      mount();

      await user.type(el('input'), 'NE61 1AA{Enter}');
      await user.type(el('input'), ' {Enter}');

      expect(lookupPostcode).toHaveBeenCalledTimes(1);
    });

    it('is superseded by Use my location', async () => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      const { first } = await secondText(user);
      await user.click(el('use-location'));

      await act(async () => { first.reject(new Error('400')); });
      await act(async () => { requests[0].ok(FIX); });

      gone('error');
      expect(el('found-postcode')).toHaveTextContent('DH1 3SS');
    });
  });

  it('after a found location and Change, Look up finds the filled postcode again', async () => {
    const user = userEvent.setup();
    const requests = heldGeolocation();
    reverseLookupPostcode.mockResolvedValue(DURHAM);
    lookupPostcode.mockResolvedValue(DURHAM);
    mount();
    await user.click(el('use-location'));
    await act(async () => { requests[0].ok(FIX); });

    await user.click(el('change'));
    await user.click(el('lookup'));

    expect(el('found-postcode')).toHaveTextContent('DH1 3SS');
  });

  describe('where a failure leaves focus', () => {
    const failures = [
      ['a typed lookup', async (user) => {
        const lookup = deferred();
        lookupPostcode.mockReturnValue(lookup.promise);
        await user.type(el('input'), 'zz{Enter}');
        return () => lookup.reject(new Error('400'));
      }],
      ['a location request', async (user, requests) => {
        await user.click(el('use-location'));
        return () => requests[0].fail({ code: 1 });
      }],
    ];

    it.each(failures)('%s that fails leaves focus where the reader moved it', async (_name, start) => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      mount();
      const fail = await start(user, requests);
      el('secondary').focus();

      await act(async () => { fail(); });

      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(el('secondary')).toHaveFocus();
    });

    it.each(failures)('%s that fails puts focus in the field when nothing else holds it', async (_name, start) => {
      const user = userEvent.setup();
      const requests = heldGeolocation();
      mount();
      const fail = await start(user, requests);
      // What a browser does when the pressed button is disabled; jsdom leaves focus on it.
      act(() => { document.activeElement.blur(); });

      await act(async () => { fail(); });

      expect(el('input')).toHaveFocus();
    });

    it('a failed Look up press puts focus in the field although the button still holds it', async () => {
      const user = userEvent.setup();
      lookupPostcode.mockRejectedValue(new Error('400'));
      mount();
      await user.type(el('input'), 'zz');

      await user.click(el('lookup'));

      expect(el('input')).toHaveFocus();
    });
  });
});

