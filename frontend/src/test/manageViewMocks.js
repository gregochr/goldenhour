/**
 * The module replacements the ManageView shell pins share. Import this before the view.
 */
import { vi } from 'vitest';

vi.mock('../api/runsApi.js', async () => ({ fetchRuns: (await import('./manageViewStubs.jsx')).api.fetchRuns }));
vi.mock('../api/waitlistApi.js', async () => ({ getWaitlist: (await import('./manageViewStubs.jsx')).api.getWaitlist }));
vi.mock('../api/forecastApi.js', async () => ({
  fetchLocations: (await import('./manageViewStubs.jsx')).api.fetchLocations,
}));
vi.mock('../components/runs/RunsView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('runs'));
vi.mock('../components/ModelSelectionView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('models'));
vi.mock('../components/SchedulerView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('scheduler'));
vi.mock('../components/TravelDaysView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('traveldays'));
vi.mock('../components/LocationManagementView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('locations'));
vi.mock('../components/RegionManagementView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('regions'));
vi.mock('../components/AreaManagementView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('areas'));
vi.mock('../components/SeasonsAdminView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('seasons'));
vi.mock('../components/TideManagementView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('tides'));
vi.mock('../components/UserManagementView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('users'));
vi.mock('../components/WaitlistManagementView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('waitlist'));
vi.mock('../components/skyeval/SkyEvalView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('skyeval'));
vi.mock('../components/HotTopicSimulation.jsx', async () => (await import('./manageViewStubs.jsx')).probe('hottopics'));
vi.mock('../components/WarningsAdminPanel.jsx', async () => (await import('./manageViewStubs.jsx')).probe('warnings'));
vi.mock('../components/RewindView.jsx', async () => (await import('./manageViewStubs.jsx')).probe('rewind'));
