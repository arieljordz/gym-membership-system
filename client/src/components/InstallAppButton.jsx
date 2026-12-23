import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { canPromptInstall, isIOS, isStandalone, promptInstall, subscribeInstall } from "../pwa.js";

/**
 * "Install app" button. Renders nothing when the app is already installed or
 * the browser can't install it. On iOS it explains Share → Add to Home Screen.
 */
export default function InstallAppButton({ className = "btn btn-outline-secondary btn-sm", label = "Install app" }) {
  const [available, setAvailable] = useState(canPromptInstall());
  const [installed, setInstalled] = useState(isStandalone());

  useEffect(() => {
    const unsubscribe = subscribeInstall(() => {
      setAvailable(canPromptInstall());
      setInstalled(isStandalone());
    });
    const mq = window.matchMedia?.("(display-mode: standalone)");
    const onChange = () => setInstalled(isStandalone());
    mq?.addEventListener?.("change", onChange);
    return () => {
      unsubscribe();
      mq?.removeEventListener?.("change", onChange);
    };
  }, []);

  const ios = isIOS();
  if (installed || (!available && !ios)) return null;

  const onClick = async () => {
    if (ios && !available) {
      toast.info('To install: tap the Share button, then "Add to Home Screen".', { autoClose: 7000 });
      return;
    }
    const outcome = await promptInstall();
    if (outcome === "accepted") toast.success("FitZone installed");
  };

  return (
    <button type="button" className={className} onClick={onClick} title="Install FitZone on this device">
      <i className="bi bi-download" aria-hidden="true" />
      {label && <span className="ms-1 d-none d-md-inline">{label}</span>}
    </button>
  );
}
