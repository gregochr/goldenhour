/** The health stream, pinned UP, for `App` suites that do not read it. */
import { vi } from 'vitest';

vi.mock('../hooks/useHealthStatus.js', () => ({
  useHealthStatus: () => ({ status: 'UP', degraded: false, services: [], checkedAt: null }),
}));
