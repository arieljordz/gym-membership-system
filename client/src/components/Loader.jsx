export default function Loader({ full = false, label = "Loading..." }) {
  return (
    <div className={`d-flex align-items-center justify-content-center ${full ? "vh-100" : "py-5"}`} role="status">
      <div className="text-center">
        <div className="spinner-border text-primary" aria-hidden="true" />
        <div className="mt-2 text-muted small">{label}</div>
      </div>
    </div>
  );
}
