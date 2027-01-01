import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import ModelSelectionView from '../components/ModelSelectionView.jsx';
import { getAvailableModels } from '../api/modelsApi.js';
import { getLowCloudBlend, setLowCloudBlend } from '../api/lowCloudBlendApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { forgetLowCloudBlendSaves } from '../utils/lowCloudBlendSaves.js';
import { deferred } from './askFixtures.js';

vi.mock('../api/modelsApi.js', () => ({ getAvailableModels: vi.fn(), setActiveModel: vi.fn() }));
vi.mock('../api/lowCloudBlendApi.js', () => ({ getLowCloudBlend: vi.fn(), setLowCloudBlend: vi.fn() }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: vi.fn() }));

const NEAR = 'BATCH_NEAR_TERM';
const FAR = 'BATCH_FAR_TERM';

const MODELS = { available: ['HAIKU'], configs: {}, tokenRates: {}, costProfiles: {} };

/** The server's answer with these two settings, never changed unless said. */
function held(near = 'OFF', further = 'OFF', over = {}) {
  return {
    near: { setting: near, changedAt: null, changedBy: null },
    further: { setting: further, changedAt: null, changedBy: null },
    firstRatingChangeAt: null,
    ...over,
  };
}

const settle = () => act(async () => {});

const openTab = async (tab) => {
  fireEvent.click(screen.getByTestId(`config-tab-${tab}`));
  await settle();
};

async function mount(tab = NEAR) {
  render(<ModelSelectionView />);
  await settle();
  await openTab(tab);
}

const box = (setting) => screen.getByTestId(`low-cloud-blend-${setting}`);

/** Which of the tab's boxes are ticked, in the order drawn. */
const ticks = (tab) => (tab === NEAR ? ['RECORD', 'RESCUE'] : ['RECORD', 'TWO_DAYS', 'TWO_AND_THREE_DAYS'])
  .map((setting) => box(setting).checked);

const press = async (setting) => {
  fireEvent.click(box(setting));
  await settle();
};

beforeEach(() => {
  vi.resetAllMocks();
  forgetLowCloudBlendSaves();
  window.location.hash = '';
  useAuth.mockReturnValue({ isAdmin: true });
  getAvailableModels.mockResolvedValue(MODELS);
  getLowCloudBlend.mockResolvedValue(held());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('where the card shows', () => {
  it('is on the two batch tabs only', async () => {
    await mount(NEAR);
    expect(screen.getByTestId('low-cloud-blend-card')).toBeInTheDocument();
    await openTab(FAR);
    expect(screen.getByTestId('low-cloud-blend-card')).toBeInTheDocument();
    for (const tab of ['AURORA_EVALUATION', 'BRIEFING_GLOSS', 'ASK', 'ASK_READY']) {
      await openTab(tab);
      expect(screen.queryByTestId('low-cloud-blend-card')).not.toBeInTheDocument();
    }
  });

  it('says what each tab does and when it starts', async () => {
    await mount(NEAR);
    expect(screen.getByRole('heading', { name: 'Low cloud from four weather models' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Record what it says, next to the figure we use now. Ratings do not change.' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Give places ruled out for low cloud a second chance. Changes ratings.' })).toBeInTheDocument();
    expect(screen.getByText('Starts with the next forecast run.')).toBeInTheDocument();

    await openTab(FAR);
    expect(screen.getByRole('checkbox', { name: 'Use it two days ahead, wherever it is available. Changes ratings.' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Use it three days ahead as well. Changes ratings.' })).toBeInTheDocument();
    expect(screen.getByText('Starts with the next overnight run. Settled areas may keep their current rating for up to a day and a half.')).toBeInTheDocument();
  });
});

describe('the ladder', () => {
  it.each([
    [NEAR, 'OFF', [false, false]],
    [NEAR, 'RECORD', [true, false]],
    [NEAR, 'RESCUE', [true, true]],
    [FAR, 'OFF', [false, false, false]],
    [FAR, 'RECORD', [true, false, false]],
    [FAR, 'TWO_DAYS', [true, true, false]],
    [FAR, 'TWO_AND_THREE_DAYS', [true, true, true]],
  ])('%s at %s ticks its own box and those above', async (tab, setting, expected) => {
    getLowCloudBlend.mockResolvedValue(tab === NEAR ? held(setting) : held('OFF', setting));

    await mount(tab);

    expect(ticks(tab)).toEqual(expected);
  });

  it.each([
    [NEAR, 'OFF', 'RECORD', 'NEAR', 'RECORD'],
    [NEAR, 'OFF', 'RESCUE', 'NEAR', 'RESCUE'],
    [NEAR, 'RECORD', 'RESCUE', 'NEAR', 'RESCUE'],
    [NEAR, 'RECORD', 'RECORD', 'NEAR', 'OFF'],
    [NEAR, 'RESCUE', 'RESCUE', 'NEAR', 'RECORD'],
    [NEAR, 'RESCUE', 'RECORD', 'NEAR', 'OFF'],
    [FAR, 'OFF', 'RECORD', 'FURTHER', 'RECORD'],
    [FAR, 'OFF', 'TWO_DAYS', 'FURTHER', 'TWO_DAYS'],
    [FAR, 'OFF', 'TWO_AND_THREE_DAYS', 'FURTHER', 'TWO_AND_THREE_DAYS'],
    [FAR, 'RECORD', 'RECORD', 'FURTHER', 'OFF'],
    [FAR, 'RECORD', 'TWO_DAYS', 'FURTHER', 'TWO_DAYS'],
    [FAR, 'RECORD', 'TWO_AND_THREE_DAYS', 'FURTHER', 'TWO_AND_THREE_DAYS'],
    [FAR, 'TWO_DAYS', 'RECORD', 'FURTHER', 'OFF'],
    [FAR, 'TWO_DAYS', 'TWO_DAYS', 'FURTHER', 'RECORD'],
    [FAR, 'TWO_DAYS', 'TWO_AND_THREE_DAYS', 'FURTHER', 'TWO_AND_THREE_DAYS'],
    [FAR, 'TWO_AND_THREE_DAYS', 'RECORD', 'FURTHER', 'OFF'],
    [FAR, 'TWO_AND_THREE_DAYS', 'TWO_DAYS', 'FURTHER', 'RECORD'],
    [FAR, 'TWO_AND_THREE_DAYS', 'TWO_AND_THREE_DAYS', 'FURTHER', 'TWO_DAYS'],
  ])('%s at %s, a press on %s saves %s %s', async (tab, setting, pressed, scope, saved) => {
    getLowCloudBlend.mockResolvedValue(tab === NEAR ? held(setting) : held('OFF', setting));
    setLowCloudBlend.mockResolvedValue(tab === NEAR ? held(saved) : held('OFF', saved));
    await mount(tab);

    await press(pressed);

    expect(setLowCloudBlend).toHaveBeenCalledTimes(1);
    expect(setLowCloudBlend).toHaveBeenCalledWith(scope, saved);
  });

  it('draws what the server answers, not what was pressed', async () => {
    setLowCloudBlend.mockResolvedValue(held('RECORD'));
    await mount(NEAR);

    await press('RESCUE');

    expect(ticks(NEAR)).toEqual([true, false]);
  });
});

describe('while a save is out', () => {
  it('keeps focus, marks the boxes busy and ignores another press', async () => {
    const out = deferred();
    setLowCloudBlend.mockReturnValue(out.promise);
    await mount(NEAR);
    box('RECORD').focus();

    await press('RECORD');

    expect(box('RECORD')).toHaveFocus();
    expect(box('RECORD')).not.toBeDisabled();
    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('low-cloud-blend-status')).toHaveTextContent('Saving…');
    expect(ticks(NEAR)).toEqual([false, false]);
    await press('RESCUE');
    expect(setLowCloudBlend).toHaveBeenCalledTimes(1);

    await act(async () => { out.resolve(held('RECORD')); });
    expect(box('RECORD')).toHaveFocus();
    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'false');
    expect(screen.getByTestId('low-cloud-blend-status')).toHaveTextContent('Saved');
    expect(ticks(NEAR)).toEqual([true, false]);
    // The other half was not saved, so its card does not say so.
    await openTab(FAR);
    expect(screen.getByTestId('low-cloud-blend-status')).toBeEmptyDOMElement();
  });

  it('drops "Saved" at the next press, and when the screen is left', async () => {
    setLowCloudBlend.mockResolvedValueOnce(held('RECORD')).mockReturnValue(new Promise(() => {}));
    await mount(NEAR);
    await press('RECORD');

    await press('RESCUE');
    expect(screen.getByTestId('low-cloud-blend-status')).toHaveTextContent(/^Saving…$/);

    cleanup();
    forgetLowCloudBlendSaves();
    await mount(NEAR);
    expect(screen.getByTestId('low-cloud-blend-status')).toBeEmptyDOMElement();
  });

  it('holds the boxes after changing tab, on both tabs', async () => {
    setLowCloudBlend.mockReturnValue(new Promise(() => {}));
    await mount(NEAR);
    await press('RECORD');

    await openTab(FAR);
    await press('RECORD');

    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'true');
    expect(setLowCloudBlend).toHaveBeenCalledTimes(1);
    expect(getLowCloudBlend).toHaveBeenCalledTimes(1);
  });
});

describe('a save that fails', () => {
  it.each([
    ['a timeout', { code: 'ECONNABORTED', request: {} }, 'No answer came back, so the change to the low-cloud setting for today and tomorrow may have been made'],
    ['a 409', { response: { status: 409, data: { error: 'A forecast run is sending its requests.' } } }, 'A forecast run is sending its requests.'],
    ['a server error', { response: { status: 500 } }, 'The low-cloud setting for today and tomorrow could not be saved'],
  ])('says %s, reads the setting again and shows what the server holds', async (_name, error, message) => {
    // The change landed all the same (a timeout's case), so the server's answer differs from what was shown.
    getLowCloudBlend.mockResolvedValueOnce(held()).mockResolvedValue(held('RESCUE'));
    setLowCloudBlend.mockRejectedValue(error);
    await mount(NEAR);

    await press('RECORD');

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(getLowCloudBlend).toHaveBeenCalledTimes(2);
    expect(ticks(NEAR)).toEqual([true, true]);
    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'false');
  });

  it('never draws the pressed box when the read back fails too', async () => {
    getLowCloudBlend.mockResolvedValueOnce(held()).mockRejectedValue({ response: { status: 500 } });
    setLowCloudBlend.mockRejectedValue({ response: { status: 500 } });
    await mount(NEAR);

    await press('RESCUE');

    expect(ticks(NEAR)).toEqual([false, false]);
    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'false');
  });

  it('does not go on saying "Saved" from the press before', async () => {
    setLowCloudBlend.mockResolvedValueOnce(held('RECORD')).mockRejectedValue({ response: { status: 500 } });
    await mount(NEAR);
    await press('RECORD');

    await press('RESCUE');

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('low-cloud-blend-status')).toBeEmptyDOMElement();
  });

  it('says it is checking, not saving, while it reads the setting back', async () => {
    const back = deferred();
    getLowCloudBlend.mockResolvedValueOnce(held()).mockReturnValue(back.promise);
    setLowCloudBlend.mockRejectedValue({ response: { status: 500 } });
    await mount(NEAR);

    await press('RECORD');

    expect(screen.getByTestId('low-cloud-blend-status')).toHaveTextContent(/^Checking the current setting…$/);
    await act(async () => { back.resolve(held()); });
    expect(screen.getByTestId('low-cloud-blend-status')).toBeEmptyDOMElement();
  });

  it('names the further half', async () => {
    setLowCloudBlend.mockRejectedValue({ response: { status: 500 } });
    await mount(FAR);

    await press('RECORD');

    expect(screen.getByRole('alert'))
      .toHaveTextContent('The low-cloud setting for two and three days ahead could not be saved');
  });

  it('is said on a tab with no card, once on the page, when the tab is changed first', async () => {
    const out = deferred();
    setLowCloudBlend.mockReturnValue(out.promise);
    await mount(NEAR);
    await press('RECORD');
    await openTab('AURORA_EVALUATION');

    await act(async () => { out.reject({ response: { status: 500 } }); });

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert'))
      .toHaveTextContent('The low-cloud setting for today and tomorrow could not be saved');
    await openTab(NEAR);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('clears the message on the next press', async () => {
    setLowCloudBlend.mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValue(held('RECORD'));
    await mount(NEAR);
    await press('RECORD');

    await press('RECORD');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('a read that fails', () => {
  it('says so and draws no boxes, rather than showing everything off', async () => {
    getLowCloudBlend.mockRejectedValue({ response: { status: 500 } });

    await mount(NEAR);

    expect(screen.getByRole('alert')).toHaveTextContent('The low-cloud settings could not be loaded');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('low-cloud-blend-history')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('is said on the card only', async () => {
    getLowCloudBlend.mockRejectedValue({ response: { status: 500 } });

    await mount('AURORA_EVALUATION');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes when a save from an earlier visit then succeeds', async () => {
    const out = deferred();
    setLowCloudBlend.mockReturnValue(out.promise);
    await mount(NEAR);
    await press('RECORD');
    cleanup();
    getLowCloudBlend.mockRejectedValue({ response: { status: 500 } });
    await mount(NEAR);
    expect(screen.getByRole('alert')).toHaveTextContent('The low-cloud settings could not be loaded');

    await act(async () => { out.resolve(held('RECORD')); });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(ticks(NEAR)).toEqual([true, false]);
    expect(screen.getByTestId('low-cloud-blend-status')).toHaveTextContent('Saved');
  });

  it('says it is loading until the answer comes', async () => {
    getLowCloudBlend.mockReturnValue(new Promise(() => {}));

    await mount(NEAR);

    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

describe('the history lines', () => {
  it('gives both halves on both tabs, in UK time, and no first change before there is one', async () => {
    // 23:30 UTC on 30 June is 00:30 on 1 July in the UK (summer time).
    getLowCloudBlend.mockResolvedValue(held('RECORD', 'OFF', {
      near: { setting: 'RECORD', changedAt: '2027-06-30T23:30:00Z', changedBy: 'greg' },
    }));

    await mount(NEAR);

    const history = () => screen.getByTestId('low-cloud-blend-history');
    expect(history()).toHaveTextContent('Today and tomorrow: last changed 1 Jul 2027, 00:30');
    expect(history()).toHaveTextContent('Two and three days ahead: never changed');
    expect(history()).not.toHaveTextContent('First switched on');
    await openTab(FAR);
    expect(history()).toHaveTextContent('Today and tomorrow: last changed 1 Jul 2027, 00:30');
    expect(history()).toHaveTextContent('Two and three days ahead: never changed');
  });

  it('gives when ratings were first changed once there is such a time', async () => {
    getLowCloudBlend.mockResolvedValue(held('OFF', 'OFF', { firstRatingChangeAt: '2027-01-04T09:12:00Z' }));

    await mount(NEAR);

    expect(screen.getByTestId('low-cloud-blend-history'))
      .toHaveTextContent('First switched on to change ratings: 4 Jan 2027, 09:12');
  });
});

describe('a save that outlives the screen', () => {
  async function pressAndLeave() {
    const out = deferred();
    setLowCloudBlend.mockReturnValue(out.promise);
    await mount(NEAR);
    await press('RECORD');
    cleanup();
    return out;
  }

  it('holds the next visit until it lands, then shows what it answered', async () => {
    const out = await pressAndLeave();

    await mount(NEAR);
    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'true');
    expect(ticks(NEAR)).toEqual([false, false]);
    await press('RESCUE');
    expect(setLowCloudBlend).toHaveBeenCalledTimes(1);

    await act(async () => { out.resolve(held('RECORD')); });
    expect(ticks(NEAR)).toEqual([true, false]);
    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'false');
  });

  it('that failed after the screen was left is said on the Aurora tab it opens on', async () => {
    const out = await pressAndLeave();
    await act(async () => { out.reject({ response: { status: 500 } }); });

    await mount('AURORA_EVALUATION');

    expect(screen.getByRole('alert'))
      .toHaveTextContent('The low-cloud setting for today and tomorrow could not be saved');
  });

  it('that failed is still said when the models themselves cannot be loaded', async () => {
    const out = await pressAndLeave();
    await act(async () => { out.reject({ response: { status: 500 } }); });
    getAvailableModels.mockRejectedValue(new Error('down'));

    render(<ModelSelectionView />);
    await settle();

    expect(screen.getByRole('alert'))
      .toHaveTextContent('The low-cloud setting for today and tomorrow could not be saved');
  });

  it('that fails while the next visit is up is said there, and the setting read again', async () => {
    const out = await pressAndLeave();
    await mount(NEAR);
    getLowCloudBlend.mockResolvedValue(held('RECORD'));

    await act(async () => { out.reject({ code: 'ECONNABORTED', request: {} }); });

    expect(screen.getByRole('alert')).toHaveTextContent('No answer came back, so the change to the low-cloud setting for today and tomorrow may have been made');
    expect(ticks(NEAR)).toEqual([true, false]);
    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'false');
    cleanup();
    await mount(NEAR);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('that failed with no screen up is said on the next visit, once', async () => {
    const out = await pressAndLeave();
    await act(async () => { out.reject({ response: { status: 500 } }); });

    await mount(NEAR);

    expect(screen.getByRole('alert')).toHaveTextContent('The low-cloud setting for today and tomorrow could not be saved');
    expect(box('RECORD')).toHaveAttribute('aria-disabled', 'false');
    cleanup();
    await mount(NEAR);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
