/** options: [[value, label, icon]] */
export default function FilterTabs({ label, options, value, onChange }) {
  return (
    <div className="btn-group filter-tabs" role="group" aria-label={label}>
      {options.map(([v, text, icon]) => (
        <button
          key={v || "all"}
          type="button"
          className={`btn btn-sm ${value === v ? "btn-primary" : "btn-outline-secondary"}`}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
        >
          <i className={`bi ${icon} me-1`} aria-hidden="true" />
          {text}
        </button>
      ))}
    </div>
  );
}
