import { createContext, useCallback, useContext, useId, useState } from "react";
import Modal from "./Modal.jsx";

const ConfirmContext = createContext(null);

/**
 * const confirm = useConfirm();
 * const answer = await confirm({ title, message, confirmLabel, confirmIcon, danger, fields });
 *
 * Resolves to null when dismissed, otherwise to an object with the value of
 * each field ({} when there are none). Fields: { name, label, help, ...input
 * attributes }. cancelLabel and cancelIcon change the other button.
 */
export const useConfirm = () => useContext(ConfirmContext);

export default function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const id = useId();

  const confirm = useCallback((options) => new Promise((resolve) => setRequest({ ...options, resolve })), []);

  const finish = (answer) => {
    request.resolve(answer);
    setRequest(null);
  };
  const submit = (e) => {
    e.preventDefault();
    finish(Object.fromEntries(new FormData(e.currentTarget)));
  };

  const fields = request?.fields || [];
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <Modal
          title={request.title}
          size="sm"
          onClose={() => finish(null)}
          onSubmit={submit}
          footer={
            <>
              {/* Without fields, keyboard focus starts on the safe choice. */}
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => finish(null)}
                data-autofocus={fields.length ? undefined : ""}
              >
                <i className={`bi ${request.cancelIcon || "bi-x-lg"} me-2`} aria-hidden="true" />
                {request.cancelLabel || "Cancel"}
              </button>
              <button className={`btn ${request.danger ? "btn-danger" : "btn-primary"}`}>
                <i className={`bi ${request.confirmIcon || "bi-check-lg"} me-2`} aria-hidden="true" />
                {request.confirmLabel || "Confirm"}
              </button>
            </>
          }
        >
          {request.message && <p className={fields.length ? "mb-3" : "mb-0"}>{request.message}</p>}
          {fields.map(({ name, label, help, ...input }, i) => (
            <div key={name} className={i < fields.length - 1 ? "mb-3" : ""}>
              <label className="form-label" htmlFor={`${id}-${name}`}>
                {label}
              </label>
              <input
                id={`${id}-${name}`}
                name={name}
                className="form-control"
                aria-describedby={help ? `${id}-${name}-help` : undefined}
                data-autofocus={i === 0 ? "" : undefined}
                {...input}
              />
              {help && (
                <div className="form-text" id={`${id}-${name}-help`}>
                  {help}
                </div>
              )}
            </div>
          ))}
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}
