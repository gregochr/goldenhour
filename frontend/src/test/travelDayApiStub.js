import { vi } from 'vitest';

// The travel-day API as spies: vi.mock('../api/travelDayApi', () => import('./travelDayApiStub.js')).
export const fetchTravelDays = vi.fn();
export const addTravelDay = vi.fn();
export const updateTravelDay = vi.fn();
export const deleteTravelDay = vi.fn();
