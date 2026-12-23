// `color` tints the icon only when it carries meaning; others stay neutral.
const TONES = ["success", "danger", "info"];

export default function StatCard({ icon, label, value, color, sub }) {
  const tone = TONES.includes(color) ? `text-${color}-emphasis bg-${color}-subtle` : "";
  return (
    <div className="card stat-card shadow-sm h-100">
      <div className="card-body d-flex align-items-center gap-3">
        <div className={`icon ${tone}`}>
          <i className={`bi ${icon}`} aria-hidden="true" />
        </div>
        <div>
          <div className="text-muted small">{label}</div>
          <div className="stat-value">{value}</div>
          {sub && <div className="small text-muted">{sub}</div>}
        </div>
      </div>
    </div>
  );
}
