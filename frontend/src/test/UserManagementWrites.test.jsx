/**
 * What the admin Users screen writes: which request, how often and in what order, where a late answer lands, and
 * what becomes of a password (frontend debt plan, batch D5). Several tests pin today's behaviour where it is not
 * what one would choose; each says so.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import {
  getUsers, createUser, resetUserPassword, updateUserEmail, updateUserRole, updateUserEnabled, deleteUser,
  getUserSubRegions, saveUserSubRegions, optOutUserMarketing, resendVerification, clearUserSubRegionLock,
} from '../api/userApi.js';
import { getSubRegionPolicy } from '../api/subRegionPolicyApi.js';
import UserManagementView from '../components/UserManagementView.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import {
  POLICY, PICKS, SECRET, makeUser, makeState, fixtureUsers, rowFor, renderList, openReader, deferred, refusal,
  openAdd, fillAdd, pressCreate, confirm,
} from './userViewKit.jsx';
import { forgetUserRefusals } from '../utils/userRefusals.js';

vi.mock('../api/userApi.js', async () => (await import('./userApiMock.js')).userApiMock());
vi.mock('../api/subRegionPolicyApi.js', async () => (await import('./userApiMock.js')).policyApiMock());
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

const JANE = makeUser({ id: 8, username: 'jane', email: 'jane@example.com', role: 'PRO_USER' });

const spies = [];

beforeEach(() => {
  vi.clearAllMocks();
  forgetUserRefusals();
  window.location.hash = '';
  useIsMobile.mockReturnValue(false);
  useIsSplitLayout.mockReturnValue(false);
  getSubRegionPolicy.mockResolvedValue(POLICY);
  getUserSubRegions.mockResolvedValue(makeState());
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) {
    spies.push(vi.spyOn(console, name));
  }
});

afterEach(() => {
  spies.splice(0).forEach((spy) => spy.mockRestore());
});

const reads = () => getUsers.mock.calls.length;
const byTestId = (id) => screen.getByTestId(id);
const toast = () => screen.queryByTestId('sub-region-toast');
/** A refusal answered after its form was left: kept at the top of the screen until dismissed. */
const notice = () => screen.queryByTestId('users-notice');
const heading = (name) => screen.queryByRole('heading', { name });
const settle = () => act(async () => {});

/** Nothing outside the open form may hold a password: not the page, the address, history, storage or a log. */
function expectNoTrace(secret) {
  const bare = secret.trim();
  expect(document.body.innerHTML).not.toContain(bare);
  expect(window.location.href).not.toContain(bare);
  expect(`${JSON.stringify(window.history.state)}`).not.toContain(bare);
  expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toContain(bare);
  for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(bare);
}

/** The panel is shut, the address is the bare tab's and the list has been read a second time. */
function expectClosedAndReadAgain() {
  expect(screen.queryByTestId('user-panel')).toBeNull();
  expect(window.location.hash).toBe('#manage/users');
  expect(reads()).toBe(2);
}

const pressClose = () => fireEvent.click(screen.getByRole('button', { name: /^Close / }));

describe('Add user: the request', () => {
  it('is one POST on a double press, with trimmed names and the password exactly as typed', async () => {
    createUser.mockReturnValue(deferred().promise);
    await renderList();
    openAdd();
    fillAdd({ username: '  jane ', email: ' jane@example.com ' });

    pressCreate();
    pressCreate();

    expect(createUser).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(createUser.mock.calls[0])).toBe(JSON.stringify([
      { username: 'jane', password: SECRET, email: 'jane@example.com', role: 'PRO_USER' },
    ]));
    expect(reads()).toBe(1);
  });

  it.each([
    ['nothing typed at all', { username: '', email: '', password: '' }, 'Username and password are required.'],
    ['a bad username and no password', { username: 'a', password: '  ' }, 'Username and password are required.'],
    ['a bad username and a bad email', { username: 'a', email: 'x' },
      'Username must be 3-30 characters: letters, numbers, hyphens, or underscores.'],
    ['a bad username and no email', { username: 'a', email: '' },
      'Username must be 3-30 characters: letters, numbers, hyphens, or underscores.'],
    ['an email of spaces', { email: '   ' }, 'Email address is required.'],
    ['a bad email', { email: ' x ' }, 'Please enter a valid email address.'],
  ])('shows one message and sends nothing for %s', async (_name, fields, message) => {
    await renderList();
    openAdd();
    fillAdd(fields);

    pressCreate();

    expect(screen.getAllByRole('alert').map((node) => node.textContent)).toEqual([message]);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('keeps what was typed and the shown password after a refusal, and a retry is one more POST', async () => {
    createUser.mockRejectedValueOnce(refusal('Username already exists'));
    await renderList();
    openAdd();
    fillAdd();
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));

    pressCreate();

    expect(await screen.findByRole('alert')).toHaveTextContent('Username already exists');
    expect(screen.getByLabelText('Password')).toHaveValue(SECRET);
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    expect(toast()).toBeNull();
    createUser.mockReturnValue(deferred().promise);
    pressCreate();
    expect(createUser).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(reads()).toBe(1);
  });

  it('starts empty and masked each time it is opened', async () => {
    await renderList();
    openAdd();
    fillAdd();
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    pressClose();

    openAdd();

    for (const label of ['Username', 'Email', 'Password']) expect(screen.getByLabelText(label)).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Role')).toHaveValue('LITE_USER');
  });
});

describe('Add user: after the server has made the account', () => {
  /** Add user is pressed and the server has answered; the read of the list is still out. */
  async function createAndHoldTheRead() {
    createUser.mockResolvedValue(JANE);
    await renderList();
    openAdd();
    fillAdd();
    const reload = deferred();
    getUsers.mockReturnValueOnce(reload.promise);
    pressCreate();
    await waitFor(() => expect(reads()).toBe(2));
    return reload;
  }

  it('reads the list again first, then opens the new account and says so, leaving no password behind', async () => {
    const reload = await createAndHoldTheRead();

    expect(byTestId('user-add-panel')).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/users');
    expect(toast()).toBeNull();
    expect(getUserSubRegions).not.toHaveBeenCalled();

    await act(async () => reload.resolve([...fixtureUsers(), JANE]));

    expect(await screen.findByRole('heading', { name: 'jane' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/users/8');
    expect(toast()).toHaveTextContent('Added jane.');
    expect(screen.queryByTestId('user-add-panel')).toBeNull();
    expect(getUserSubRegions.mock.calls).toEqual([[8]]);
    expect(createUser).toHaveBeenCalledTimes(1);
    expectNoTrace(SECRET);
  });

  it('stays busy until the panel closes, so a second press during that read sends nothing', async () => {
    const reload = await createAndHoldTheRead();
    await settle();

    expect(byTestId('create-user')).toBeDisabled();
    pressCreate();
    expect(createUser).toHaveBeenCalledTimes(1);

    await act(async () => reload.resolve([...fixtureUsers(), JANE]));
    expect(screen.queryByTestId('user-add-panel')).toBeNull();
  });

  it('is one POST for two presses that arrive before the form has redrawn', async () => {
    createUser.mockReturnValue(deferred().promise);
    await renderList();
    openAdd();
    fillAdd();

    act(() => {
      pressCreate();
      pressCreate();
    });

    expect(createUser).toHaveBeenCalledTimes(1);
  });

  it('closes the form and says so for an answer with no id or name', async () => {
    createUser.mockResolvedValue({});
    await renderList();
    openAdd();
    fillAdd();

    pressCreate();

    await waitFor(() => expect(toast()).toHaveTextContent('Added the user.'));
    expectClosedAndReadAgain();
  });

  it('keeps the list and drops the dead address when the read after it fails', async () => {
    createUser.mockResolvedValue(JANE);
    await renderList();
    openAdd();
    fillAdd();
    getUsers.mockRejectedValue(new Error('down'));

    pressCreate();

    await waitFor(() => expect(toast()).toHaveTextContent('Added jane.'));
    await waitFor(() => expect(window.location.hash).toBe('#manage/users'));
    expect(screen.queryByTestId('user-panel')).toBeNull();
    expect(rowFor('anna_r')).toBeInTheDocument();
    expect(screen.queryByTestId('users-load-error')).toBeNull();
  });

  async function addThen(meanwhile) {
    const post = deferred();
    createUser.mockReturnValue(post.promise);
    await renderList();
    openAdd();
    fillAdd();
    pressCreate();
    await meanwhile();
    getUsers.mockResolvedValue([...fixtureUsers(), JANE]);
    return post;
  }

  it('leaves a reader opened meanwhile alone, lists the new account and says so', async () => {
    const post = await addThen(() => openReader('anna_r'));

    await act(async () => post.resolve(JANE));

    expect(heading('anna_r')).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/users/1');
    expect(rowFor('jane')).toBeInTheDocument();
    expect(toast()).toHaveTextContent('Added jane.');
  });

  it('leaves a second Add form, opened meanwhile, as it is', async () => {
    const post = await addThen(async () => {
      pressClose();
      openAdd();
      fillAdd({ username: 'next_one' });
    });

    await act(async () => post.resolve(JANE));

    expect(screen.getByLabelText('Username')).toHaveValue('next_one');
    expect(window.location.hash).toBe('#manage/users');
    expect(toast()).toHaveTextContent('Added jane.');
  });

  it('says in a notice, naming them, what was refused after the form was left', async () => {
    const post = deferred();
    createUser.mockReturnValue(post.promise);
    await renderList();
    openAdd();
    fillAdd();
    pressCreate();
    await openReader('anna_r');

    await act(async () => post.reject(refusal('Username already exists')));

    expect(notice()).toHaveTextContent("Couldn't add jane: Username already exists");
    expect(screen.getAllByRole('alert')).toEqual([expect.objectContaining({ textContent: "Couldn't add jane: Username already exists" })]);
    expect(heading('anna_r')).toBeInTheDocument();
    expect(reads()).toBe(1);
    expectNoTrace(SECRET);
  });
});

async function openEdit(username = 'anna_r') {
  await openReader(username);
  const id = fixtureUsers().find((u) => u.username === username).id;
  fireEvent.click(await screen.findByTestId(`edit-user-${id}`));
  return byTestId('user-edit-account');
}

function change({ email, role }) {
  if (email !== undefined) {
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  }
  if (role !== undefined) {
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: role } });
  }
}

const pressSave = () => fireEvent.click(screen.getByRole('button', { name: /^Sav/ }));
const editing = () => screen.queryByTestId('user-edit-account');

describe('Edit account: the writes', () => {
  it('sends the email, waits for it, then sends the role, once each however often it is pressed', async () => {
    const emailPut = deferred();
    const rolePut = deferred();
    updateUserEmail.mockReturnValue(emailPut.promise);
    updateUserRole.mockReturnValue(rolePut.promise);
    await renderList();
    await openEdit();
    change({ email: ' new@example.com ', role: 'PRO_USER' });

    pressSave();
    pressSave();

    expect(updateUserEmail.mock.calls).toEqual([[1, 'new@example.com']]);
    expect(updateUserRole).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(byTestId('edit-cancel')).toBeDisabled();

    await act(async () => emailPut.resolve({ message: 'Verification re-sent.' }));
    pressSave();

    expect(updateUserRole.mock.calls).toEqual([[1, 'PRO_USER']]);
    expect(reads()).toBe(1);
    expect(editing()).not.toBeNull();

    await act(async () => rolePut.resolve({}));

    expect(await screen.findByTestId('user-reader-panel')).toBeInTheDocument();
    expect(updateUserEmail).toHaveBeenCalledTimes(1);
    expect(updateUserRole).toHaveBeenCalledTimes(1);
    expect(reads()).toBe(2);
    expect(toast()).toHaveTextContent('Verification re-sent.');
  });

  it('writes nothing when nothing changed, spaces around the address included, and still reads the list', async () => {
    await renderList();
    await openEdit();
    change({ email: '  anna.r@example.com  ' });

    pressSave();

    expect(await screen.findByTestId('user-reader-panel')).toBeInTheDocument();
    expect(updateUserEmail).not.toHaveBeenCalled();
    expect(updateUserRole).not.toHaveBeenCalled();
    expect(reads()).toBe(2);
    expect(toast()).toBeNull();
  });

  it('sends no role after a refused email, reads nothing and stays on the form', async () => {
    updateUserEmail.mockRejectedValue(refusal('That address is taken'));
    await renderList();
    await openEdit();
    change({ email: 'taken@example.com', role: 'PRO_USER' });

    pressSave();

    expect(await screen.findByRole('alert')).toHaveTextContent('That address is taken');
    expect(screen.queryByTestId('edit-notice')).toBeNull();
    expect(updateUserRole).not.toHaveBeenCalled();
    expect(reads()).toBe(1);
    expect(screen.getByLabelText('Email')).toHaveValue('taken@example.com');
  });

  it('after a refused role, shows the notice, reads the list, then shows the error beside it', async () => {
    updateUserEmail.mockResolvedValue({ message: 'Verification re-sent.' });
    updateUserRole.mockRejectedValue(refusal('Role change refused'));
    await renderList();
    await openEdit();
    change({ email: 'new@example.com', role: 'PRO_USER' });
    const reload = deferred();
    getUsers.mockReturnValueOnce(reload.promise);

    pressSave();
    await waitFor(() => expect(reads()).toBe(2));
    await settle();

    expect(byTestId('edit-notice')).toHaveTextContent('Verification re-sent.');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();

    const saved = fixtureUsers().map((u) => (u.id === 1 ? { ...u, email: 'new@example.com' } : u));
    await act(async () => reload.resolve(saved));

    expect(screen.getByRole('alert')).toHaveTextContent('Role change refused');
    expect(byTestId('edit-notice')).toHaveTextContent('Verification re-sent.');
    expect(byTestId('save-edit-1')).toBeEnabled();
    expect(toast()).toBeNull();

    // The read made the saved address the account's own, so a retry writes the role alone. The notice stays.
    updateUserRole.mockResolvedValue({});
    pressSave();
    expect(await screen.findByTestId('user-reader-panel')).toBeInTheDocument();
    expect(updateUserEmail).toHaveBeenCalledTimes(1);
    expect(updateUserRole).toHaveBeenCalledTimes(2);
  });
});

describe('Edit account: an answer that arrives after switching reader', () => {
  async function saveThenSwitch(put) {
    updateUserEmail.mockReturnValue(put.promise);
    await renderList();
    await openEdit();
    change({ email: 'new@example.com' });
    pressSave();
    await openEdit('bea.holy');
  }

  it('leaves the other reader\'s Edit form open, reads the list and shows the server message', async () => {
    const put = deferred();
    await saveThenSwitch(put);

    await act(async () => put.resolve({ message: 'Verification re-sent.' }));

    expect(editing()).toHaveTextContent('Edit bea.holy');
    expect(window.location.hash).toBe('#manage/users/2');
    expect(reads()).toBe(2);
    expect(toast()).toHaveTextContent('Verification re-sent.');
  });

  async function openPicks() {
    fireEvent.click(await screen.findByTestId('change-picks'));
    return byTestId('user-change-picks');
  }

  it.each([
    ['their Change picks', 'user-change-picks', openPicks],
    ['a fresh Edit form', 'user-edit-account',
      async () => fireEvent.click(await screen.findByTestId('edit-user-1'))],
  ])('leaves %s open when the same reader was reopened that way', async (_name, testId, reopen) => {
    const put = deferred();
    await saveThenSwitch(put);
    await openReader('anna_r');
    await reopen();

    await act(async () => put.resolve({}));

    expect(byTestId(testId)).toBeInTheDocument();
  });

  it('leaves another reader\'s Edit form open when a save of picks answers late', async () => {
    const put = deferred();
    saveUserSubRegions.mockReturnValue(put.promise);
    await renderList();
    await openReader('anna_r');
    await openPicks();
    fireEvent.click(byTestId('save-picks'));
    await openEdit('bea.holy');

    await act(async () => put.resolve(makeState()));

    expect(editing()).toHaveTextContent('Edit bea.holy');
    expect(toast()).toHaveTextContent("Saved anna_r's picks.");
  });

  it('keeps a refusal off the other reader\'s form and says it in a notice', async () => {
    const put = deferred();
    await saveThenSwitch(put);

    await act(async () => put.reject(refusal('That address is taken')));

    expect(notice()).toHaveTextContent("Couldn't save anna_r: That address is taken");
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(editing()).toHaveTextContent('Edit bea.holy');
    expect(screen.getByLabelText('Email')).toHaveValue('bea@example.com');
    expect(reads()).toBe(1);
  });
});

describe('a form reopened while a save is out', () => {
  const box = (name) => within(byTestId('user-change-picks')).getByRole('checkbox', { name });
  const pickBox = () => box(/Berwick & Holy Island/);
  const withEmail = (email) => fixtureUsers().map((u) => (u.id === 1 ? { ...u, email } : u));
  const openPicks = async () => fireEvent.click(await screen.findByTestId('change-picks'));
  const onePick = () => makeState({ picks: [PICKS[1]] });

  async function saveOnePickLess() {
    const put = deferred();
    saveUserSubRegions.mockReturnValue(put.promise);
    await renderList();
    await openReader('anna_r');
    await openPicks();
    fireEvent.click(pickBox());
    fireEvent.click(byTestId('save-picks'));
    return put;
  }

  /** Anna's save is out, and her Edit form has been left and opened again. */
  async function saveThenReopen(write, typed) {
    const put = deferred();
    write.mockReturnValue(put.promise);
    await renderList();
    await openEdit();
    change(typed);
    pressSave();
    fireEvent.click(rowFor('anna_r'));
    fireEvent.click(await screen.findByTestId('edit-user-1'));
    return put;
  }

  it('follows the account, and sends no old email with a change of role', async () => {
    updateUserRole.mockResolvedValue({});
    const put = await saveThenReopen(updateUserEmail, { email: 'new@example.com' });
    getUsers.mockResolvedValue(fixtureUsers().map((u) => (u.id === 1 ? { ...u, email: 'new@example.com' } : u)));

    await act(async () => put.resolve({}));

    expect(screen.getByLabelText('Email')).toHaveValue('new@example.com');
    change({ role: 'PRO_USER' });
    await act(async () => pressSave());
    expect(updateUserEmail).toHaveBeenCalledTimes(1);
    expect(updateUserRole.mock.calls).toEqual([[1, 'PRO_USER']]);
  });

  it('stays open when the same reader\'s Edit was left with Escape and opened again', async () => {
    const put = deferred();
    updateUserEmail.mockReturnValue(put.promise);
    await renderList();
    await openEdit();
    change({ email: 'new@example.com' });
    pressSave();
    fireEvent.keyDown(screen.getByRole('heading', { name: 'Edit anna_r' }), { key: 'Escape' });
    fireEvent.click(await screen.findByTestId('edit-user-1'));

    await act(async () => put.resolve({}));

    expect(editing()).not.toBeNull();
  });

  it('does not restore a pick the save has removed', async () => {
    const put = await saveOnePickLess();
    fireEvent.click(rowFor('anna_r'));
    await openPicks();
    getUserSubRegions.mockResolvedValue(onePick());

    await act(async () => put.resolve(onePick()));

    expect(pickBox()).not.toBeChecked();
  });

  it('reads the sub-regions again for a reader reopened before the save answered', async () => {
    const put = await saveOnePickLess();
    await openReader('bea.holy');
    await openReader('anna_r');
    expect(await screen.findByTestId('panel-pick-count')).toHaveTextContent('2 of 3');
    getUserSubRegions.mockResolvedValue(onePick());

    await act(async () => put.resolve(onePick()));

    expect(byTestId('panel-pick-count')).toHaveTextContent('1 of 3');
  });

  it('keeps a pick another save stored, and leaves the choice to the admin past the limit', async () => {
    const put = deferred();
    saveUserSubRegions.mockReturnValue(put.promise);
    await renderList();
    await openReader('anna_r');
    await openPicks();
    fireEvent.click(box(/Alnwick & the Coquet Coast/));
    fireEvent.click(byTestId('save-picks'));
    fireEvent.click(rowFor('anna_r'));
    await openPicks();
    fireEvent.click(box(/Bamburgh to Howick/));
    const alnwick = { areaId: 12, name: 'Alnwick & the Coquet Coast', regionName: 'Northumberland & Tyneside' };

    const stored = makeState({ picks: [...PICKS, alnwick] });
    getUserSubRegions.mockResolvedValue(stored);

    await act(async () => put.resolve(stored));

    expect(box(/Alnwick & the Coquet Coast/)).toBeChecked();
    expect(box(/Bamburgh to Howick/)).toBeChecked();
    expect(screen.getByText('4 of 3 chosen')).toBeInTheDocument();
    expect(byTestId('save-picks')).toBeDisabled();
  });

  it('follows the account again once what was typed is back to the saved address', async () => {
    updateUserRole.mockResolvedValue({});
    const put = await saveThenReopen(updateUserEmail, { email: 'new@example.com' });
    change({ email: 'anna.r@example.comx' });
    change({ email: 'anna.r@example.com' });
    getUsers.mockResolvedValue(withEmail('new@example.com'));

    await act(async () => put.resolve({}));
    change({ role: 'PRO_USER' });
    await act(async () => pressSave());

    expect(updateUserEmail).toHaveBeenCalledTimes(1);
  });

  it('shows the role a late save stored, and does not write the old one back', async () => {
    updateUserEmail.mockResolvedValue({});
    const put = await saveThenReopen(updateUserRole, { role: 'PRO_USER' });
    getUsers.mockResolvedValue(fixtureUsers().map((u) => (u.id === 1 ? { ...u, role: 'PRO_USER' } : u)));

    await act(async () => put.resolve({}));
    expect(screen.getByLabelText('Role')).toHaveValue('PRO_USER');
    change({ email: 'new@example.com' });
    await act(async () => pressSave());

    expect(updateUserRole).toHaveBeenCalledTimes(1);
  });

  it('says in a notice that a save of picks was refused after moving on', async () => {
    const put = await saveOnePickLess();
    await openReader('bea.holy');

    await act(async () => put.reject(refusal('Choose at most 3 sub-regions')));

    expect(notice()).toHaveTextContent("Couldn't save anna_r: Choose at most 3 sub-regions");
  });
});

describe('an address that names a reader', () => {
  it('waits for the list, then replaces an unknown id with the bare tab, adding no history entry', async () => {
    window.location.hash = '#manage/users/999';
    const load = deferred();
    getUsers.mockReturnValue(load.promise);
    render(<UserManagementView />);

    expect(screen.getByText('Loading users...')).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/users/999');
    const entries = window.history.length;

    await act(async () => load.resolve(fixtureUsers()));

    expect(window.location.hash).toBe('#manage/users');
    expect(window.history.length).toBe(entries);
    expect(screen.queryByTestId('user-panel')).toBeNull();
    expect(screen.queryByText('Loading users...')).toBeNull();
    expect(reads()).toBe(1);
    expect(getUserSubRegions).not.toHaveBeenCalled();
  });

  it('keeps the id when the list cannot be loaded, and draws no list', async () => {
    window.location.hash = '#manage/users/999';
    getUsers.mockRejectedValue(new Error('down'));
    render(<UserManagementView />);

    expect(await screen.findByTestId('users-load-error')).toHaveTextContent("Couldn't load users.");
    expect(window.location.hash).toBe('#manage/users/999');
    expect(screen.queryByTestId('user')).toBeNull();
    expect(screen.queryByText('Loading users...')).toBeNull();
  });

  it('starts another reader on their own view when the address moves during an edit', async () => {
    await renderList();
    await openEdit();

    await act(async () => {
      window.location.hash = '#manage/users/2';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(await screen.findByTestId('user-reader-panel')).toBeInTheDocument();
    expect(heading('bea.holy')).toBeInTheDocument();
    expect(editing()).toBeNull();
  });
});

async function startDelete() {
  const del = deferred();
  deleteUser.mockReturnValue(del.promise);
  await renderList();
  await openReader('anna_r');
  await confirm('delete-user-1', 'Delete account');
  return del;
}

async function deleteThenSwitch() {
  const del = await startDelete();
  await openReader('bea.holy');
  return del;
}

describe('Delete', () => {
  const withoutAnna = () => fixtureUsers().filter((u) => u.id !== 1);

  it('sends one DELETE, reads the list, then closes the panel and puts focus on the search box', async () => {
    const del = await startDelete();
    const button = byTestId('delete-user-1');

    expect(deleteUser.mock.calls).toEqual([[1]]);
    expect(reads()).toBe(1);
    expect(button).toHaveTextContent('Deleting…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    const reload = deferred();
    getUsers.mockReturnValueOnce(reload.promise);

    await act(async () => del.resolve({}));

    expect(reads()).toBe(2);
    expect(heading('anna_r')).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-disabled', 'true');

    await act(async () => reload.resolve(withoutAnna()));

    expectClosedAndReadAgain();
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(deleteUser).toHaveBeenCalledTimes(1);
  });

  it('is one DELETE for two confirms that arrive before the dialog has gone', async () => {
    deleteUser.mockReturnValue(deferred().promise);
    await renderList();
    await openReader('anna_r');
    fireEvent.click(await screen.findByTestId('delete-user-1'));
    const yes = within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete account' });

    act(() => {
      fireEvent.click(yes);
      fireEvent.click(yes);
    });

    expect(deleteUser).toHaveBeenCalledTimes(1);
  });

  it('can be pressed again after a refusal', async () => {
    deleteUser.mockRejectedValue(refusal('Cannot delete'));
    await renderList();
    await openReader('anna_r');
    await confirm('delete-user-1', 'Delete account');
    await screen.findByText('Cannot delete');
    expect(byTestId('delete-user-1')).toHaveTextContent('Delete');
    expect(byTestId('delete-user-1')).not.toHaveAttribute('aria-disabled');

    await confirm('delete-user-1', 'Delete account');

    expect(deleteUser).toHaveBeenCalledTimes(2);
  });

  it('leaves another reader open when the answer arrives after switching', async () => {
    const del = await deleteThenSwitch();
    getUsers.mockResolvedValue(withoutAnna());

    await act(async () => del.resolve({}));

    expect(heading('bea.holy')).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/users/2');
    expect(reads()).toBe(2);
  });

  it('closes the deleted reader\'s panel when they were reopened and the list could not be read', async () => {
    const del = await deleteThenSwitch();
    await openReader('anna_r');
    getUsers.mockRejectedValue(new Error('down'));

    await act(async () => del.resolve({}));

    expectClosedAndReadAgain();
  });

  it('keeps a late refusal off the other reader and says it in a notice', async () => {
    const del = await deleteThenSwitch();

    await act(async () => del.reject(refusal('Cannot delete')));

    expect(notice()).toHaveTextContent("Couldn't delete anna_r: Cannot delete");
    expect(screen.queryByTestId('panel-action-error')).toBeNull();
    expect(heading('bea.holy')).toBeInTheDocument();
  });
});

describe('an answer that arrives after the screen has gone', () => {
  it.each([
    ['an add', createUser, async () => {
      openAdd();
      fillAdd();
      pressCreate();
    }],
    ['a delete', deleteUser, async () => {
      await openReader('anna_r');
      await confirm('delete-user-1', 'Delete account');
    }],
  ])('leaves the address alone after %s', async (_name, write, start) => {
    const answer = deferred();
    write.mockReturnValue(answer.promise);
    getUsers.mockResolvedValue(fixtureUsers());
    const { unmount } = render(<UserManagementView />);
    await screen.findByTestId('users');
    await start();
    unmount();
    window.location.hash = '#manage/runs';

    await act(async () => answer.resolve(JANE));

    expect(window.location.hash).toBe('#manage/runs');
  });
});

describe('an account action refused after moving to another reader', () => {
  const users = () => fixtureUsers().map((u) => (u.id === 1 ? { ...u, marketingEmailOptIn: true } : u));

  it.each([
    ['reset', resetUserPassword, 'anna_r', () => confirm('reset-password-1', 'Reset password')],
    ['disable', updateUserEnabled, 'anna_r', () => confirm('disable-user-1', 'Disable')],
    ['enable', updateUserEnabled, 'stormchaser', async () => fireEvent.click(await screen.findByTestId('enable-user-7'))],
    ['opt out', optOutUserMarketing, 'anna_r', () => confirm('marketing-opt-out-1', 'Opt out')],
    ['clear the lock of', clearUserSubRegionLock, 'bea.holy', () => confirm('clear-lock', 'Clear lock')],
    ['resend to', resendVerification, 'hollie.w', async () => fireEvent.click(await screen.findByTestId('resend-verify-4'))],
  ])('says, naming them, that the %s was refused', async (what, write, username, press) => {
    const answer = deferred();
    write.mockReturnValue(answer.promise);
    await renderList(users());
    await openReader(username, makeState({ status: 'LOCKED', nextChangeOn: '2026-11-14' }));
    await press();
    await openReader('mkphoto');

    await act(async () => answer.reject(refusal('Not today')));

    expect(notice()).toHaveTextContent(`Couldn't ${what} ${username}: Not today`);
  });
});

describe('the temporary password window', () => {
  const TEMP = 'Zq7-temporary';
  const modal = () => screen.queryByTestId('temp-password-modal');
  let writeText;

  beforeEach(() => {
    writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    resetUserPassword.mockResolvedValue({ temporaryPassword: TEMP });
  });

  afterEach(() => {
    delete navigator.clipboard;
  });

  it('copies exactly the password, and after Done it is gone for good', async () => {
    await renderList();
    await openReader('anna_r');
    await confirm('reset-password-1', 'Reset password');

    expect(await screen.findByTestId('temp-password-value')).toHaveTextContent(TEMP);
    expect(modal()).toHaveTextContent('Temporary password for anna_r');
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(byTestId('copy-temp-password'));
    expect(writeText.mock.calls).toEqual([[TEMP]]);

    fireEvent.click(byTestId('close-temp-password-modal'));

    expect(modal()).toBeNull();
    expectNoTrace(TEMP);
    await openReader('bea.holy');
    await openReader('anna_r');
    expect(modal()).toBeNull();
    expectNoTrace(TEMP);
    expect(resetUserPassword.mock.calls).toEqual([[1]]);
    expect(reads()).toBe(1);
  });

  /** Both readers are reset; bea's password is on screen and anna's has answered behind it. */
  async function resetTwoReaders() {
    const first = deferred();
    resetUserPassword.mockReturnValueOnce(first.promise).mockResolvedValue({ temporaryPassword: SECRET });
    await renderList();
    await openReader('anna_r');
    await confirm('reset-password-1', 'Reset password');
    await openReader('bea.holy');
    await confirm('reset-password-2', 'Reset password');
    await screen.findByTestId('temp-password-modal');
    await act(async () => first.resolve({ temporaryPassword: TEMP }));
  }

  it('shows the next password after Done, so that neither is lost', async () => {
    await resetTwoReaders();

    expect(modal()).toHaveTextContent('Temporary password for bea.holy');
    fireEvent.click(byTestId('close-temp-password-modal'));
    expect(modal()).toHaveTextContent('Temporary password for anna_r');
    expect(byTestId('temp-password-value')).toHaveTextContent(TEMP);
    fireEvent.click(byTestId('close-temp-password-modal'));
    expect(modal()).toBeNull();
    expectNoTrace(TEMP);
  });

  it('gives the next password a window of its own, so a repeated key press cannot dismiss it', async () => {
    await resetTwoReaders();
    const done = byTestId('close-temp-password-modal');
    done.focus();

    fireEvent.click(done);

    expect(byTestId('close-temp-password-modal')).not.toBe(done);
    expect(byTestId('close-temp-password-modal')).not.toHaveFocus();
  });

  it('keeps a second password for the same reader, reset again with the window open', async () => {
    resetUserPassword.mockResolvedValueOnce({ temporaryPassword: TEMP }).mockResolvedValue({ temporaryPassword: SECRET });
    await renderList();
    await openReader('anna_r');
    await confirm('reset-password-1', 'Reset password');
    await screen.findByTestId('temp-password-modal');
    // The window holds no focus trap, so a keyboard can still reach Reset behind it.
    fireEvent.click(byTestId('reset-password-1'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reset password' })));

    fireEvent.click(byTestId('close-temp-password-modal'));

    expect(byTestId('temp-password-value').textContent).toBe(SECRET);
  });

  it('keeps Reset busy while a delete is confirmed over it', async () => {
    resetUserPassword.mockReturnValue(deferred().promise);
    deleteUser.mockReturnValue(deferred().promise);
    await renderList();
    await openReader('anna_r');
    await confirm('reset-password-1', 'Reset password');

    await confirm('delete-user-1', 'Delete account');

    expect(byTestId('reset-password-1')).toHaveAttribute('aria-disabled', 'true');
  });

  it('puts focus back on Reset after Done', async () => {
    await renderList();
    await openReader('anna_r');
    const press = (button) => {
      button.focus();
      fireEvent.click(button);
    };
    press(byTestId('reset-password-1'));
    press(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset password' }));
    const done = await screen.findByTestId('close-temp-password-modal');
    done.focus();

    fireEvent.click(done);

    expect(byTestId('reset-password-1')).toHaveFocus();
  });

  it('names the reader it was reset for when the answer arrives after switching', async () => {
    const put = deferred();
    resetUserPassword.mockReturnValue(put.promise);
    await renderList();
    await openReader('anna_r');
    await confirm('reset-password-1', 'Reset password');
    await openReader('bea.holy');

    await act(async () => put.resolve({ temporaryPassword: TEMP }));

    expect(modal()).toHaveTextContent('Temporary password for anna_r');
    expect(heading('bea.holy')).toBeInTheDocument();
  });
});

describe('the panel\'s names and buttons', () => {
  const aside = () => byTestId('user-panel');
  const back = () => byTestId('user-back');

  it('names the panel and the back button for each body, and offers Edit only on a reader\'s own view', async () => {
    useIsMobile.mockReturnValue(true);
    await renderList();
    openAdd();
    expect(aside()).toHaveAccessibleName('Add user');
    expect(back()).toHaveAccessibleName('Back to Users');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    pressClose();

    await openReader('anna_r');
    expect(aside()).toHaveAccessibleName('Reader anna_r');
    expect(back()).toHaveAccessibleName('Back to Users');
    const edit = within(byTestId('user-backbar')).getByRole('button', { name: 'Edit' });
    expect(edit.outerHTML).toBe('<button type="button" class="text-sm text-ink-2 hover:text-ink rounded-sm px-1 py-0.5 '
      + 'focus-visible:outline-2 focus-visible:outline-focus cursor-pointer max-[639px]:min-h-11 min-h-[44px] px-3 '
      + 'font-medium" data-testid="edit-user-1">Edit</button>');

    fireEvent.click(edit);
    expect(aside()).toHaveAccessibleName('Reader anna_r');
    expect(back()).toHaveAccessibleName('Back to anna_r');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    fireEvent.click(back());
    expect(heading('anna_r')).toBeInTheDocument();
    fireEvent.click(back());
    expect(screen.queryByTestId('user-panel')).toBeNull();
    expect(window.location.hash).toBe('#manage/users');
  });

  it('has no back-bar Edit on a desktop, where the panel keeps its own', async () => {
    await renderList();
    await openReader('anna_r');

    expect(screen.getAllByTestId('edit-user-1')).toHaveLength(1);
    expect(screen.queryByTestId('user-backbar')).toBeNull();
  });

  it('closes an Add form opened from a reader, leaving no reader behind it', async () => {
    await renderList();
    await openReader('anna_r');

    openAdd();

    expect(window.location.hash).toBe('#manage/users');
    expect(screen.queryByTestId('user-reader-panel')).toBeNull();
    pressClose();
    expect(screen.queryByTestId('user-panel')).toBeNull();
    expect(updateUserEnabled).not.toHaveBeenCalled();
  });
});

describe('what stays put', () => {
  it('keeps the temporary password window open on Escape', async () => {
    resetUserPassword.mockResolvedValue({ temporaryPassword: SECRET });
    await renderList();
    await openReader('anna_r');
    await confirm('reset-password-1', 'Reset password');
    await screen.findByTestId('temp-password-modal');

    fireEvent.keyDown(document.activeElement, { key: 'Escape' });

    expect(byTestId('temp-password-value')).toBeInTheDocument();
  });

  it('goes back to the reader on a press of their own row during an edit', async () => {
    useIsSplitLayout.mockReturnValue(true);
    await renderList();
    await openEdit();

    fireEvent.click(rowFor('anna_r'));

    expect(await screen.findByTestId('user-reader-panel')).toBeInTheDocument();
    expect(editing()).toBeNull();
  });

  it('keeps the same password field, still focused, as it is typed into', async () => {
    await renderList();
    openAdd();
    const field = screen.getByLabelText('Password');
    field.focus();

    fireEvent.change(field, { target: { value: SECRET } });

    expect(screen.getByLabelText('Password')).toBe(field);
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('autocomplete', 'new-password');
  });

  it('logs no password when it is shown', async () => {
    await renderList();
    openAdd();
    fillAdd();

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));

    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET.trim());
  });

  it('clears the old error while a second save is out', async () => {
    updateUserEmail.mockRejectedValueOnce(refusal('That address is taken'));
    await renderList();
    await openEdit();
    change({ email: 'new@example.com' });
    pressSave();
    await screen.findByRole('alert');
    updateUserEmail.mockReturnValue(deferred().promise);

    pressSave();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(updateUserEmail).toHaveBeenCalledTimes(2);
  });

  it('still says a user was added when the answer is null', async () => {
    createUser.mockResolvedValue(null);
    await renderList();
    openAdd();
    fillAdd();

    pressCreate();

    await waitFor(() => expect(toast()).toHaveTextContent('Added the user.'));
  });
});
