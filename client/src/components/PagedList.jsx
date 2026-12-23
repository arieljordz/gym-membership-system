import DataList from "./DataList.jsx";
import EmptyState, { LoadError } from "./EmptyState.jsx";
import Loader from "./Loader.jsx";
import Pagination from "./Pagination.jsx";

/** Shows a `usePagedList` result as a DataList with its loading, error and empty states. */
export default function PagedList({ list, what, empty, ...dataList }) {
  if (list.error) return <LoadError what={what} onRetry={list.reload} />;
  if (!list.items) return <Loader />;
  if (list.items.length === 0) return <EmptyState {...empty} />;
  return (
    <div className={list.loading ? "list-loading" : ""} aria-busy={list.loading}>
      <DataList items={list.items} {...dataList} />
      <Pagination page={list.meta.page} pages={list.meta.pages} onChange={list.setPage} />
    </div>
  );
}
