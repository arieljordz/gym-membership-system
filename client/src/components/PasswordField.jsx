import { useState } from "react";

/** A labelled password input with a button to show what was typed. */
export default function PasswordField({ id, label, help, error, ...input }) {
  const [shown, setShown] = useState(false);
  const note = error || help;
  return (
    <div>
      <label className="form-label" htmlFor={id}>
        {label}
      </label>
      <div className="password-field">
        <input
          {...input}
          id={id}
          type={shown ? "text" : "password"}
          className={`form-control ${error ? "is-invalid" : ""}`}
          aria-invalid={Boolean(error)}
          aria-describedby={note ? `${id}-note` : undefined}
          autoCapitalize="none"
          spellCheck={false}
        />
        <button
          type="button"
          className="icon-btn"
          onClick={() => setShown(!shown)}
          aria-label={`Show ${label.toLowerCase()}`}
          aria-pressed={shown}
        >
          <i className={`bi ${shown ? "bi-eye-slash" : "bi-eye"}`} aria-hidden="true" />
        </button>
      </div>
      {note && (
        <div className={error ? "field-error" : "form-text"} id={`${id}-note`} role={error ? "alert" : undefined}>
          {note}
        </div>
      )}
    </div>
  );
}
