import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

// Open dialogs, topmost last: only the top one reacts to Escape and Tab.
const stack = [];

/**
 * Accessible dialog; a bottom sheet on phones. Keeps keyboard focus inside,
 * closes on Escape or a click outside, and gives focus back when it closes.
 * Pass `onSubmit` to make the body and footer one form. Sizes: sm, lg, or flow
 * (full screen on phones). While `locked` it can't be closed.
 */
export default function Modal({ title, onClose, onSubmit, footer, size = "", closeOnBackdrop = true, locked = false, children }) {
  const titleId = useId();
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = locked ? () => {} : onClose;

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    stack.push(dialog);
    document.body.style.overflow = "hidden";
    (dialog.querySelector("[data-autofocus]") || dialog).focus();

    const onKeyDown = (e) => {
      if (stack[stack.length - 1] !== dialog) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      } else if (e.key === "Tab") {
        const items = [...dialog.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === dialog)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      stack.splice(stack.indexOf(dialog), 1);
      if (!stack.length) document.body.style.overflow = "";
      opener?.focus?.();
    };
  }, []);

  const Body = onSubmit ? "form" : "div";
  return createPortal(
    <div className="dialog-backdrop" onMouseDown={(e) => closeOnBackdrop && e.target === e.currentTarget && closeRef.current()}>
      <div
        ref={ref}
        className={`dialog ${size ? `dialog-${size}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="dialog-header">
          <h2 className="dialog-title" id={titleId}>
            {title}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} disabled={locked} aria-label="Close">
            <i className="bi bi-x-lg" aria-hidden="true" />
          </button>
        </div>
        <Body className="dialog-form" onSubmit={onSubmit}>
          <div className="dialog-body">{children}</div>
          {footer && <div className="dialog-footer">{footer}</div>}
        </Body>
      </div>
    </div>,
    document.body
  );
}
