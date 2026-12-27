import { useMemo, useState } from 'react';
import { jobMatchesFilters, jobMatchesSearch } from '../utils/schedulerView.js';

/** The default filters: every job, no chip on. */
const NO_FILTERS = { type: 'all', status: null, claude: false, failed: false };

/**
 * The All jobs tab's search and chips, and the jobs they leave. They live in the view, so they outlast a change of tab.
 *
 * @param {Array<object>} jobs every served job
 * @returns {object} {@code {filters, search, setSearch, visibleJobs, filterKey, handleType, handleAll, handleStatus,
 *   handleFlag}}; {@code filterKey} changes exactly when a filter input does
 */
export default function useSchedulerFilters(jobs) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [search, setSearch] = useState('');

  const visibleJobs = useMemo(
    () => jobs.filter((job) => jobMatchesFilters(job, filters) && jobMatchesSearch(job, search)),
    [jobs, filters, search],
  );
  const filterKey = `${filters.type}|${filters.status}|${filters.claude}|${filters.failed}|${search}`;

  // A type chip pressed again turns itself off; All (no chip on) clears every chip.
  const handleType = (type) => setFilters((f) => ({ ...f, type: f.type === type ? 'all' : type }));
  const handleAll = () => setFilters(NO_FILTERS);
  const handleStatus = (status) => setFilters((f) => ({ ...f, status: f.status === status ? null : status }));
  const handleFlag = (flag) => setFilters((f) => ({ ...f, [flag]: !f[flag] }));

  return { filters, search, setSearch, visibleJobs, filterKey, handleType, handleAll, handleStatus, handleFlag };
}
