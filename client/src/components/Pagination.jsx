// Previous / next plus the first, last and neighbouring pages, so it fits a
// phone however many pages there are.
export default function Pagination({ page, pages, onChange }) {
  if (!pages || pages <= 1) return null;
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages);
  return (
    <nav className="d-flex justify-content-center mt-3" aria-label="Pages">
      <ul className="pagination mb-0">
        <li className={`page-item ${page <= 1 ? "disabled" : ""}`}>
          <button className="page-link" onClick={() => onChange(page - 1)} disabled={page <= 1} aria-label="Previous page">
            <i className="bi bi-chevron-left" aria-hidden="true" />
          </button>
        </li>
        {shown.map((n, i) => (
          <li key={n} className={`page-item ${n === page ? "active" : ""} ${i > 0 && n - shown[i - 1] > 1 ? "ms-2" : ""}`}>
            <button
              className="page-link"
              onClick={() => onChange(n)}
              aria-label={`Page ${n}`}
              aria-current={n === page ? "page" : undefined}
            >
              {n}
            </button>
          </li>
        ))}
        <li className={`page-item ${page >= pages ? "disabled" : ""}`}>
          <button className="page-link" onClick={() => onChange(page + 1)} disabled={page >= pages} aria-label="Next page">
            <i className="bi bi-chevron-right" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </nav>
  );
}
