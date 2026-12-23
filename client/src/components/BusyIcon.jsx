// A button's icon, swapped for a spinner while its request is running.
export default function BusyIcon({ busy, icon }) {
  return <span className={`${busy ? "spinner-border spinner-border-sm" : `bi ${icon}`} me-2`} aria-hidden="true" />;
}
