export default function EmptyState({ icon, title, children, action }) {
  return (
    <div className="card shadow-sm border-0">
      <div className="card-body text-center py-5 px-4">
        <i className={`bi ${icon} empty-icon`} aria-hidden="true" />
        <h2 className="h4 mt-3 mb-1">{title}</h2>
        {children && <p className="text-muted mb-0">{children}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

export function LoadError({ what, onRetry }) {
  return (
    <EmptyState
      icon="bi-wifi-off"
      title={`Couldn't load ${what}`}
      action={
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <i className="bi bi-arrow-clockwise me-2" aria-hidden="true" />
          Try again
        </button>
      }
    >
      Check your connection and try again.
    </EmptyState>
  );
}
