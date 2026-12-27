import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import apiClient from '../api/axiosClient.js';
import * as AuthApi from '../api/authApi.js';
import { markReadyOpened } from '../api/askApi.js';

vi.mock('../api/authApi.js');

// The background press count must never start a session renewal, whose failure signs the reader out
// (ask-follow-ups-plan.md §4). Run against the real client and its interceptors.

const TOKEN_KEY = 'goldenhour_token';
const REFRESH_KEY = 'goldenhour_refresh';

const realAdapter = apiClient.defaults.adapter;

describe('a press count refused with 401', () => {
  beforeEach(() => {
    localStorage.setItem(TOKEN_KEY, 'expired');
    localStorage.setItem(REFRESH_KEY, 'refresh');
    apiClient.defaults.adapter = vi.fn((config) => Promise.reject(Object.assign(new Error('401'), {
      config, response: { status: 401, data: {}, config },
    })));
  });

  afterEach(() => {
    apiClient.defaults.adapter = realAdapter;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    vi.restoreAllMocks();
  });

  it('neither renews the session nor signs the reader out', async () => {
    const dispatched = vi.spyOn(window, 'dispatchEvent');

    await expect(markReadyOpened('BEST_NEXT')).rejects.toMatchObject({ status: 401 });

    expect(apiClient.defaults.adapter).toHaveBeenCalledTimes(1);
    expect(AuthApi.refreshAccessToken).not.toHaveBeenCalled();
    expect(dispatched).not.toHaveBeenCalled();
    expect(localStorage.getItem(TOKEN_KEY)).toBe('expired');
    expect(localStorage.getItem(REFRESH_KEY)).toBe('refresh');
  });
});
