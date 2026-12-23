/** On/off switch, edit and delete for a plan or promo. */
export default function ItemActions({ name, on, onToggle, onEdit, onDelete }) {
  return (
    <div className="item-actions">
      <label className="form-check form-switch switch">
        <input
          type="checkbox"
          role="switch"
          className="form-check-input"
          checked={on}
          onChange={onToggle}
          aria-label={`Offer ${name}`}
        />
        <span aria-hidden="true">{on ? "On" : "Off"}</span>
      </label>
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={onEdit} aria-label={`Edit ${name}`}>
        <i className="bi bi-pencil me-1" aria-hidden="true" />
        Edit
      </button>
      <button type="button" className="btn btn-sm btn-outline-danger" onClick={onDelete} aria-label={`Delete ${name}`}>
        <i className="bi bi-trash" aria-hidden="true" />
      </button>
    </div>
  );
}
