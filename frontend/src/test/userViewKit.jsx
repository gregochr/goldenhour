/**
 * The admin Users screen's fixtures and row helpers, shared by its suites. No mocks live here: each suite
 * declares its own `vi.mock` calls, which Vitest hoists per file.
 */
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { getUsers, getUserSubRegions } from '../api/userApi.js';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';
import UserManagementView from '../components/UserManagementView.jsx';

export const POLICY = {
  liteLimit: 3, maxLimit: 24, liteUsersOverLimit: 0, candidateLimit: 3, updatedAt: null, updatedBy: null,
};

export const OPTIONS = [
  {
    regionId: 1,
    regionName: 'Northumberland & Tyneside',
    subRegions: [
      { areaId: 10, name: 'Berwick & Holy Island', locationCount: 12, exampleLocations: ['Holy Island Castle', 'Lindisfarne Point'] },
      { areaId: 11, name: 'Bamburgh to Howick', locationCount: 13, exampleLocations: ['Bamburgh Castle'] },
      { areaId: 12, name: 'Alnwick & the Coquet Coast', locationCount: 7, exampleLocations: ['Alnmouth'] },
    ],
  },
  {
    regionId: 2,
    regionName: 'The Lake District',
    subRegions: [
      { areaId: 20, name: 'Keswick & Borrowdale', locationCount: 10, exampleLocations: ['Castlerigg'] },
    ],
  },
];

export const PICKS = [
  { areaId: 10, name: 'Berwick & Holy Island', regionName: 'Northumberland & Tyneside' },
  { areaId: 20, name: 'Keswick & Borrowdale', regionName: 'The Lake District' },
];

export function makeUser(overrides = {}) {
  return {
    id: 1,
    username: 'tom_h',
    email: 'tom@example.com',
    role: 'LITE_USER',
    enabled: true,
    createdAt: '2026-10-19T09:00:00',
    lastActiveAt: '',
    termsAcceptedAt: '2026-10-19T09:00:00Z',
    termsVersion: 'April 2026',
    homePostcode: 'NE61 1AA',
    marketingEmailOptIn: false,
    subRegions: ['Berwick & Holy Island', 'Keswick & Borrowdale'],
    subRegionStatus: 'OPEN',
    freeUntil: null,
    nextChangeOn: null,
    overLimit: false,
    awaitingVerification: false,
    verificationSentAt: null,
    ...overrides,
  };
}

export function makeState(overrides = {}) {
  return {
    enforced: true,
    limit: 3,
    picks: PICKS,
    options: OPTIONS,
    suggested: [],
    status: 'OPEN',
    ...overrides,
  };
}

/** The seven readers most tests need, each a different standing. */
export function fixtureUsers() {
  return [
    makeUser({ id: 1, username: 'anna_r', email: 'anna.r@example.com', subRegionStatus: 'OPEN' }),
    makeUser({
      id: 2, username: 'bea.holy', email: 'bea@example.com', subRegionStatus: 'LOCKED', nextChangeOn: '2026-11-14',
      subRegions: ['Berwick & Holy Island', 'Bamburgh to Howick'],
    }),
    makeUser({
      id: 3, username: 'fellwalker', email: 'j.bird@example.co.uk', subRegionStatus: 'FREE_UNTIL', freeUntil: '2026-11-02',
      subRegions: ['The Langdales'],
    }),
    makeUser({
      id: 4, username: 'hollie.w', email: 'hollie@example.com', enabled: false, awaitingVerification: true,
      subRegions: [], subRegionStatus: 'FIRST_CHOICE', verificationSentAt: '2026-10-27T08:02:00Z',
    }),
    makeUser({
      id: 5, username: 'mkphoto', email: 'mk@example.com', role: 'PRO_USER', subRegionStatus: 'NOT_APPLICABLE',
      subRegions: ['Berwick & Holy Island'],
    }),
    makeUser({
      id: 6, username: 'ops_claire', email: 'claire@photocast.online', role: 'ADMIN', subRegionStatus: 'NOT_APPLICABLE',
      subRegions: [],
    }),
    makeUser({
      id: 7, username: 'stormchaser', email: 'k.lee@example.com', enabled: false, subRegionStatus: 'OPEN',
      subRegions: ['Sunderland & the Durham Coast'],
    }),
  ];
}

export function rowFor(username) {
  // A row is named "{username}, {role}, {status}, {n} sub-regions, ..." (no address, no sub-region names).
  return screen.getByRole('button', { name: new RegExp(`^${username.replace('.', '\\.')}, `) });
}

/** Every list row (a grid button), whatever it is named. */
export function allRows() {
  return screen.getAllByTestId(/^users-row-\d+$/);
}

export async function renderList(users = fixtureUsers()) {
  getUsers.mockResolvedValue(users);
  render(<UserManagementView />);
  await screen.findByTestId('users');
}

export async function openReader(username, state = makeState()) {
  getUserSubRegions.mockResolvedValue(state);
  fireEvent.click(rowFor(username));
  return screen.findByTestId('user-reader-panel');
}

/** A promise the test settles by hand: the server has not answered yet. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A refusal as axios gives it, carrying the server's words. */
export const refusal = (message) => ({ response: { data: { error: message } } });

/** The password the Add user suites type, spaces included: it must be sent exactly as typed. */
export const SECRET = ' Tp-9x!q ';

export function openAdd() {
  fireEvent.click(screen.getByRole('button', { name: 'Add user' }));
  return screen.getByTestId('user-add-panel');
}

export function fillAdd({ username = 'jane', email = 'jane@example.com', password = SECRET, role = 'PRO_USER' } = {}) {
  const panel = screen.getByTestId('user-add-panel');
  fireEvent.change(within(panel).getByLabelText('Username'), { target: { value: username } });
  fireEvent.change(within(panel).getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(within(panel).getByLabelText('Password'), { target: { value: password } });
  fireEvent.change(within(panel).getByLabelText('Role'), { target: { value: role } });
}

export const pressCreate = () => fireEvent.click(screen.getByTestId('create-user'));

/** Presses a panel action and then its confirm dialog's button. */
export async function confirm(testId, label) {
  fireEvent.click(await screen.findByTestId(testId));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }));
}

function SignOut() {
  const { logout } = useAuth();
  return <button type="button" onClick={logout}>out</button>;
}

/** Signs out through the real AuthProvider, which forgets what is kept for the reader. */
export async function signOut() {
  render(<AuthProvider><SignOut /></AuthProvider>);
  await act(async () => { fireEvent.click(screen.getByText('out')); });
}
