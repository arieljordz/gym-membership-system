import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { canPromptInstall, installSteps, isStandalone, promptInstall, subscribePwa } from "../pwa.js";
import Modal from "./Modal.jsx";

/**
 * "Install app" button, hidden only inside the installed app. Opens the
 * browser's install dialog, or explains the steps when the browser has none.
 */
export default function InstallAppButton({ className = "btn btn-outline-secondary btn-sm", iconClassName = "me-1" }) {
  const [installed, setInstalled] = useState(isStandalone());
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    const update = () => setInstalled(isStandalone());
    const unsubscribe = subscribePwa(update);
    const mq = window.matchMedia?.("(display-mode: standalone)");
    mq?.addEventListener?.("change", update);
    return () => {
      unsubscribe();
      mq?.removeEventListener?.("change", update);
    };
  }, []);

  if (installed) return null;

  const onClick = async () => {
    if (!canPromptInstall()) {
      setShowSteps(true);
      return;
    }
    const outcome = await promptInstall();
    if (outcome === "accepted") toast.success("FitZone installed");
  };

  return (
    <>
      <button type="button" className={className} onClick={onClick}>
        <i className={`bi bi-download ${iconClassName}`} aria-hidden="true" />
        Install app
      </button>
      {showSteps && (
        <Modal title="Install FitZone" size="sm" onClose={() => setShowSteps(false)}>
          <ol className="mb-3 ps-3">
            {installSteps().map((step) => (
              <li key={step} className="mb-2">
                {step}
              </li>
            ))}
          </ol>
          <p className="small text-muted mb-0">Already installed? Open FitZone from your home screen or app list.</p>
        </Modal>
      )}
    </>
  );
}
