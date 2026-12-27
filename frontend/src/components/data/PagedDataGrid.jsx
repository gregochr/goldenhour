import PropTypes from 'prop-types';
import Pagination from '../Pagination.jsx';
import DataGrid from './DataGrid.jsx';

/**
 * A {@link DataGrid} with its {@link Pagination} under it, the pair every Data list draws. It returns the two as
 * siblings, so the caller keeps the box around them (the same box its no-match state sits in).
 *
 * @param {object} props every other prop goes to {@link DataGrid}
 * @param {object} props.sort the {@code useSortAndFilter} result
 * @param {object} props.pagination the {@code usePagination} result, without its {@code pageItems}
 * @param {number} props.totalItems the number of items across all pages
 */
export default function PagedDataGrid({ sort, pagination, totalItems, ...grid }) {
  return (
    <>
      <DataGrid {...grid} sort={{ key: sort.sortKey, dir: sort.sortDir }} onSort={sort.handleSort} />
      <Pagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        pageSize={pagination.pageSize}
        totalItems={totalItems}
        onNextPage={pagination.nextPage}
        onPrevPage={pagination.prevPage}
        onFirstPage={pagination.firstPage}
        onLastPage={pagination.lastPage}
        onSetPageSize={pagination.setPageSize}
      />
    </>
  );
}

PagedDataGrid.propTypes = {
  sort: PropTypes.shape({
    sortKey: PropTypes.string,
    sortDir: PropTypes.oneOf(['asc', 'desc']),
    handleSort: PropTypes.func,
  }).isRequired,
  pagination: PropTypes.shape({
    page: PropTypes.number,
    totalPages: PropTypes.number,
    pageSize: PropTypes.number,
    nextPage: PropTypes.func,
    prevPage: PropTypes.func,
    firstPage: PropTypes.func,
    lastPage: PropTypes.func,
    setPageSize: PropTypes.func,
  }).isRequired,
  totalItems: PropTypes.number.isRequired,
};
