import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The Users screen's tables (role labels and options, status words and tones, the empty filter set, the
 * sort accessors) are built when the module loads, so the module is loaded fresh for each test and the
 * tables are read as the screen reads them.
 */
let mod;

beforeEach(async () => {
  // Fresh load: module-level tables are static, so only a load during the test exercises them.
  vi.resetModules();
  mod = await import('../utils/userAdmin.js');
});

describe('userAdmin tables', () => {
  it('words the three roles plainly, in the order the selects list them', () => {
    expect(mod.ROLE_LABELS).toEqual({ LITE_USER: 'Lite', PRO_USER: 'Pro', ADMIN: 'Admin' });
    expect(mod.ROLE_OPTIONS).toEqual([
      { value: 'LITE_USER', label: 'Lite' },
      { value: 'PRO_USER', label: 'Pro' },
      { value: 'ADMIN', label: 'Admin' },
    ]);
    expect(mod.roleLabel('PRO_USER')).toBe('Pro');
  });

  it('names the three account statuses and words each one as the screen does', () => {
    expect(mod.STATUS).toEqual({ ACTIVE: 'active', AWAITING: 'awaiting', DISABLED: 'disabled' });
    expect(mod.STATUS_LABELS).toEqual({
      active: 'Active', awaiting: 'Awaiting verification', disabled: 'Disabled',
    });
  });

  it('gives each status its own dot and text colour', () => {
    expect(mod.STATUS_TONES).toEqual({
      active: { dot: 'bg-plex-ok', text: 'text-plex-text' },
      awaiting: { dot: 'bg-verdict-marginal', text: 'text-plex-text' },
      disabled: { dot: 'bg-plex-text-muted', text: 'text-plex-text-muted' },
    });
  });

  it('starts with no search, every role and no chip toggled', () => {
    expect(mod.NO_FILTERS).toEqual({
      search: '', role: 'ALL', awaiting: false, disabled: false, noSubRegions: false, locked: false, overLimit: false,
    });
  });

  it('sorts a user by the value each column shows, a missing one last', () => {
    const lite = {
      username: 'alice', role: 'LITE_USER', subRegions: ['a', 'b'], enabled: true,
      lastActiveAt: '2026-10-27T08:00:00Z', createdAt: '2026-01-02T00:00:00Z',
    };
    const get = (key, user) => mod.USER_SORT_ACCESSORS[key](user);

    expect(get('username', lite)).toBe('alice');
    expect(get('role', lite)).toBe('Lite');
    expect(get('subRegions', lite)).toBe(2);
    expect(get('status', lite)).toBe('Active');
    expect(get('lastActive', lite)).toBe('2026-10-27T08:00:00Z');
    expect(get('joined', lite)).toBe('2026-01-02T00:00:00Z');
  });

  it('sorts a missing name as empty, a Pro reader\'s sub-regions as nothing, and absent dates as null', () => {
    const pro = { role: 'PRO_USER', enabled: false, awaitingVerification: false };
    const get = (key, user) => mod.USER_SORT_ACCESSORS[key](user);

    expect(get('username', pro)).toBe('');
    expect(get('subRegions', pro)).toBeNull();
    expect(get('subRegions', { role: 'LITE_USER' })).toBe(0);
    expect(get('status', pro)).toBe('Disabled');
    expect(get('lastActive', pro)).toBeNull();
    expect(get('joined', pro)).toBeNull();
  });
});
