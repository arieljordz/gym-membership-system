import { useSyncExternalStore } from "react";
import serverWatch from "../api/serverWatch.js";
import { applyUpdate, isUpdateReady, subscribePwa } from "../pwa.js";

const SERVER_NOTICES = {
  waking: { icon: "bi-hourglass-split", text: "The server is waking up. After a quiet time this can take a minute." },
  retrying: { icon: "bi-arrow-repeat", tone: "notice-warning", text: "Cannot reach the server. Trying again…" },
  offline: { icon: "bi-wifi-off", tone: "notice-warning", text: "You are offline. The app continues when you are connected." },
  stopped: { icon: "bi-exclamation-circle", tone: "notice-danger", text: "The server could not be reached." },
};

function Notice({ icon, tone = "", text, action, onAction }) {
  return (
    <div className={`notice ${tone}`}>
      <i className={`bi ${icon}`} aria-hidden="true" />
      <div>{text}</div>
      {action && (
        <div className="notice-actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={onAction}>
            <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" />
            {action}
          </button>
        </div>
      )}
    </div>
  );
}

/** Messages about the app itself, above every page: the server's state and new versions. */
export default function AppNotices() {
  const state = useSyncExternalStore(serverWatch.subscribe, serverWatch.getNotice);
  const updateReady = useSyncExternalStore(subscribePwa, isUpdateReady);

  return (
    <div className="app-notices" role="status">
      {state && (
        <Notice
          {...SERVER_NOTICES[state]}
          action={state === "stopped" ? "Try again" : null}
          onAction={serverWatch.retryNow}
        />
      )}
      {updateReady && (
        <Notice icon="bi-stars" tone="notice-info" text="A new version is ready" action="Reload" onAction={applyUpdate} />
      )}
    </div>
  );
}
