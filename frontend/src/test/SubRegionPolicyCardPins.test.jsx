import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import SubRegionPolicyCard from '../components/SubRegionPolicyCard.jsx';
import { getSubRegionPolicy, saveSubRegionPolicy } from '../api/subRegionPolicyApi.js';
import { deferred } from './askFixtures.js';
import { SAVED } from './waitlistPolicyFixtures.js';

vi.mock('../api/subRegionPolicyApi.js', () => ({
  getSubRegionPolicy: vi.fn(),
  saveSubRegionPolicy: vi.fn(),
}));

const settle = (run = () => {}) => act(async () => { run(); });
const box = () => screen.getByLabelText('Picks per Lite reader');
const save = () => screen.getByRole('button', { name: /Sav/ });
const type = (value) => fireEvent.change(box(), { target: { value } });
const answer = (value, liteUsersOverLimit) => ({ ...SAVED, candidateLimit: value, liteUsersOverLimit });
const gone = (id) => expect(screen.queryByTestId(id)).not.toBeInTheDocument();
const warning = () => screen.getByTestId('sub-region-policy-warning');

/** Holds the next request of a mock so the test can answer it later. */
function hold(mock) {
  const pending = deferred();
  mock.mockReturnValueOnce(pending.promise);
  return pending;
}

/** Renders the card with a loaded policy. */
async function renderLoaded(policy = SAVED, props = {}) {
  getSubRegionPolicy.mockResolvedValueOnce(policy);
  const view = render(<SubRegionPolicyCard {...props} />);
  await screen.findByTestId('sub-region-policy');
  return view;
}

describe('SubRegionPolicyCard pins', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the loading line, and nothing else, until the policy arrives', async () => {
    const load = hold(getSubRegionPolicy);
    render(<SubRegionPolicyCard />);
    expect(screen.getByText('Loading sub-region limit...')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    await settle(() => load.resolve(SAVED));
    expect(screen.queryByText('Loading sub-region limit...')).not.toBeInTheDocument();
  });

  it('asks for each new limit and never for the saved one or an invalid one', async () => {
    await renderLoaded();
    getSubRegionPolicy.mockResolvedValue(answer(2, 0));
    type('2');
    type('3');
    type('25');
    type('4');
    await settle();
    expect(getSubRegionPolicy.mock.calls).toEqual([[], [2], [4]]);
  });

  it('keeps checking when an earlier answer or failure lands before the current one', async () => {
    await renderLoaded();
    const first = hold(getSubRegionPolicy);
    const second = hold(getSubRegionPolicy);
    const third = hold(getSubRegionPolicy);
    type('2');
    type('4');
    type('5');

    await settle(() => first.resolve(answer(2, 9)));
    await settle(() => second.reject(new Error('no')));

    expect(screen.getByTestId('sub-region-policy-checking')).toBeInTheDocument();
    gone('sub-region-policy-warning');
    gone('sub-region-policy-check-failed');
    expect(save()).toBeDisabled();
    await settle(() => third.resolve(answer(5, 1)));
    expect(warning()).toHaveTextContent('1 Lite reader holds more than 5 picks.');
  });

  it('keeps the newer count when an earlier check fails late', async () => {
    await renderLoaded();
    const first = hold(getSubRegionPolicy);
    getSubRegionPolicy.mockResolvedValueOnce(answer(4, 2));
    type('2');
    type('4');
    await settle();

    await settle(() => first.reject(new Error('no')));

    expect(warning()).toHaveTextContent('2 Lite readers hold more than 4 picks.');
    gone('sub-region-policy-check-failed');
    expect(save()).toBeEnabled();
  });

  it('goes back to the saved count when the box returns to the saved limit, whatever answers late', async () => {
    await renderLoaded({ ...SAVED, liteUsersOverLimit: 3 });
    expect(warning()).toHaveTextContent('3 Lite readers hold more than 3 picks.');
    const late = hold(getSubRegionPolicy);
    type('2');
    type('3');

    await settle(() => late.resolve(answer(2, 9)));

    expect(warning()).toHaveTextContent('3 Lite readers hold more than 3 picks.');
    expect(save()).toBeDisabled();
  });

  it('shows no count for an invalid box, even when a check answers late', async () => {
    await renderLoaded({ ...SAVED, liteUsersOverLimit: 3 });
    const late = hold(getSubRegionPolicy);
    type('2');
    type('99');

    await settle(() => late.resolve(answer(2, 9)));

    gone('sub-region-policy-warning');
    gone('sub-region-policy-checking');
    expect(save()).toBeDisabled();
  });

  it('counts one pick in the singular for many readers, and nothing for nobody', async () => {
    await renderLoaded();
    getSubRegionPolicy.mockResolvedValueOnce(answer(1, 5)).mockResolvedValueOnce(answer(2, 0));
    type('1');
    await settle();
    expect(warning()).toHaveTextContent('5 Lite readers hold more than 1 pick. They keep them until they next change.');
    type('2');
    await settle();
    gone('sub-region-policy-warning');
  });

  it('sends one save for two presses, of exactly the number in the box, and locks while it is out', async () => {
    await renderLoaded();
    getSubRegionPolicy.mockResolvedValueOnce(answer(2, 0)).mockResolvedValueOnce(answer(7, 0));
    type('2');
    type('7');
    await settle();
    const pending = hold(saveSubRegionPolicy);

    fireEvent.click(save());
    fireEvent.click(save());

    expect(saveSubRegionPolicy.mock.calls).toEqual([[7]]);
    expect(save()).toHaveTextContent('Saving...');
    expect(save()).toBeDisabled();
    expect(box()).toBeDisabled();
    await settle(() => pending.resolve({ ...SAVED, liteLimit: 7 }));
    expect(save()).toHaveTextContent('Save');
    expect(box()).toHaveValue(7);
  });

  it('writes the saved number back into a box typed with a leading zero', async () => {
    await renderLoaded();
    getSubRegionPolicy.mockResolvedValueOnce(answer(2, 0));
    type('02');
    await settle();
    saveSubRegionPolicy.mockResolvedValue({ ...SAVED, liteLimit: 2 });

    await settle(() => fireEvent.click(save()));

    expect(saveSubRegionPolicy.mock.calls).toEqual([[2]]);
    expect(box().value).toBe('2');
  });

  it('keeps the box, the Save button and focus through checking, saving and saved', async () => {
    const view = await renderLoaded();
    const input = box();
    const button = save();
    const root = view.getByTestId('sub-region-policy');
    input.focus();
    getSubRegionPolicy.mockResolvedValueOnce(answer(2, 1));
    type('2');
    await settle();
    expect(input).toHaveFocus();
    saveSubRegionPolicy.mockResolvedValue({ ...SAVED, liteLimit: 2 });
    await settle(() => fireEvent.click(button));
    expect(box()).toBe(input);
    expect(save()).toBe(button);
    expect(view.getByTestId('sub-region-policy')).toBe(root);
  });

  it('shows the warning the save answers with, and clears the old note as the box changes', async () => {
    await renderLoaded();
    getSubRegionPolicy.mockResolvedValueOnce(answer(2, 0));
    type('2');
    await settle();
    saveSubRegionPolicy.mockResolvedValue({ ...SAVED, liteLimit: 2, liteUsersOverLimit: 6 });
    await settle(() => fireEvent.click(save()));
    expect(warning()).toHaveTextContent('6 Lite readers hold more than 2 picks.');

    getSubRegionPolicy.mockReturnValueOnce(new Promise(() => {}));
    type('4');

    gone('sub-region-policy-saved');
  });

  it('ignores a check still out for an earlier limit once another has been saved', async () => {
    await renderLoaded();
    const late = hold(getSubRegionPolicy);
    getSubRegionPolicy.mockResolvedValueOnce(answer(5, 0));
    type('2');
    type('5');
    await settle();
    saveSubRegionPolicy.mockResolvedValue({ ...SAVED, liteLimit: 5, liteUsersOverLimit: 0 });
    await settle(() => fireEvent.click(save()));

    await settle(() => late.resolve(answer(2, 9)));

    gone('sub-region-policy-warning');
  });

  it('clears the last refusal as the next save starts, and on the next keystroke', async () => {
    await renderLoaded();
    getSubRegionPolicy.mockResolvedValueOnce(answer(2, 0)).mockResolvedValueOnce(answer(4, 0));
    type('2');
    await settle();
    saveSubRegionPolicy.mockRejectedValueOnce(new Error('no'));
    await settle(() => fireEvent.click(save()));
    expect(screen.getByTestId('sub-region-policy-save-error')).toBeInTheDocument();
    expect(box()).toHaveValue(2);

    hold(saveSubRegionPolicy);
    fireEvent.click(save());
    gone('sub-region-policy-save-error');
  });

  it('clears a refusal when the box changes', async () => {
    await renderLoaded();
    getSubRegionPolicy.mockResolvedValue(answer(2, 0));
    type('2');
    await settle();
    saveSubRegionPolicy.mockRejectedValueOnce(new Error('no'));
    await settle(() => fireEvent.click(save()));

    type('4');

    gone('sub-region-policy-save-error');
    await settle();
  });

  it('never offers to save a number with a decimal point', async () => {
    await renderLoaded();

    type('2.5');
    await settle();

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number from 1 to 24.');
    expect(save()).toBeDisabled();
    expect(getSubRegionPolicy).toHaveBeenCalledTimes(1);
  });

  it('drops a check that fails after a save, even one typed the same way as the box before it', async () => {
    await renderLoaded();
    const first = hold(getSubRegionPolicy);
    hold(getSubRegionPolicy);
    getSubRegionPolicy.mockResolvedValueOnce(answer(2, 0));
    type('02');
    type('5');
    type('02');
    await settle();
    saveSubRegionPolicy.mockResolvedValue({ ...SAVED, liteLimit: 2 });
    await settle(() => fireEvent.click(save()));

    await settle(() => first.reject(new Error('no')));

    gone('sub-region-policy-check-failed');
  });

  it.each([
    ['checking', 'status', () => getSubRegionPolicy.mockReturnValueOnce(new Promise(() => {}))],
    ['check-failed', 'alert', () => getSubRegionPolicy.mockRejectedValueOnce(new Error('no'))],
    ['warning', 'status', () => getSubRegionPolicy.mockResolvedValueOnce(answer(2, 4))],
    ['saved', 'status', () => {
      getSubRegionPolicy.mockResolvedValueOnce(answer(2, 0));
      saveSubRegionPolicy.mockResolvedValue({ ...SAVED, liteLimit: 2 });
    }],
  ])('announces the %s message with role %s', async (name, role, arrange) => {
    await renderLoaded();
    arrange();
    type('2');
    await settle();
    if (name === 'saved') await settle(() => fireEvent.click(save()));

    expect(screen.getByTestId(`sub-region-policy-${name}`)).toHaveAttribute('role', role);
  });

  it('drops a late failure from an earlier request for the number that was then saved', async () => {
    await renderLoaded();
    const first = hold(getSubRegionPolicy);
    type('2');
    getSubRegionPolicy.mockResolvedValueOnce(answer(5, 0)).mockResolvedValueOnce(answer(2, 0));
    type('5');
    await settle(() => type('2'));
    saveSubRegionPolicy.mockResolvedValueOnce({ ...SAVED, liteLimit: 2 });
    await settle(() => fireEvent.click(save()));

    await settle(() => first.reject(new Error('no')));

    expect(screen.getByTestId('sub-region-policy-saved')).toBeInTheDocument();
    gone('sub-region-policy-check-failed');
  });
});
