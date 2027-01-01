import { useEffect, useState } from "react";
import api, { getErrorMessage } from "../api/axios.js";
import { holdReload, reloadEverything } from "../api/dataVersion.js";
import { MAX_UPLOAD_MB, downloadBackup } from "../utils/backup.js";
import { formatDateTime } from "../utils/format.js";
import Modal from "./Modal.jsx";
import PasswordField from "./PasswordField.jsx";

const STEPS = ["file", "compare", "safety", "confirm"];
const TITLES = {
  file: "Choose a backup",
  compare: "Check the backup",
  safety: "Back up how things are now",
  confirm: "Restore this backup",
  running: "Restoring the backup",
  done: "Backup restored",
  failed: "Restore failed",
};
const POLL_MS = 1500;

const fileForm = (fields) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
};

const progressText = (status) => {
  if (status?.stage === "loading" && status.total) {
    return `Loading ${status.done.toLocaleString()} of ${status.total.toLocaleString()} records...`;
  }
  return status?.stage === "finishing" ? "Putting the restored data in place..." : "Checking the file...";
};

/** The steps of a restore. `runningId`: one that was already started. */
export default function RestoreDialog({ runningId = null, onClose }) {
  const [step, setStep] = useState(runningId ? "running" : "file");
  const [id, setId] = useState(runningId);
  const [file, setFile] = useState(null);
  const [backup, setBackup] = useState(null);
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(null);

  const go = (next) => {
    setStep(next);
    setError("");
    setPassword("");
  };

  const attempt = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = {
    file: () =>
      attempt(async () => {
        if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
          throw new Error(`The file is larger than ${MAX_UPLOAD_MB} MB. Restore it with the server's restore command.`);
        }
        const { data } = await api.post("/backup/check", fileForm({ file }));
        setBackup(data.data);
        go("compare");
      }),
    compare: () => go("safety"),
    safety: () =>
      saved
        ? go("confirm")
        : attempt(async () => {
            await downloadBackup(password);
            setSaved(true);
            setPassword("");
          }),
    confirm: () =>
      attempt(async () => {
        // This device reloads after the result has been read.
        holdReload(true);
        try {
          const { data } = await api.post("/backup/restore", fileForm({ password, confirm: typed, file }));
          setId(data.data.id);
          go("running");
        } catch (e) {
          holdReload(false);
          throw e;
        }
      }),
  }[step];

  const running = step === "running";
  useEffect(() => {
    if (!running) return undefined;
    holdReload(true);
    let stopped = false;
    let timer;
    const poll = async () => {
      try {
        const { data } = await api.get("/backup/status");
        if (stopped) return;
        setError("");
        setStatus(data.data);
        if (data.data?.id === id && data.data.state !== "running") {
          setStep(data.data.state);
          if (data.data.state === "failed") holdReload(false);
          return;
        }
      } catch {
        if (stopped) return;
        setError("Waiting for the server...");
      }
      timer = setTimeout(poll, POLL_MS);
    };
    poll();
    const warn = (e) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("beforeunload", warn);
    };
  }, [running, id]);

  // Leaving the page in any way ends the wait for this dialog.
  useEffect(() => () => holdReload(false), []);

  const ready = {
    file: Boolean(file),
    compare: true,
    safety: saved || Boolean(password),
    confirm: typed === "RESTORE" && Boolean(password),
  }[step];
  const label = {
    file: busy ? "Checking..." : "Check the file",
    compare: "Continue",
    safety: saved ? "Continue" : busy ? "Preparing..." : "Download a backup of now",
    confirm: busy ? "Starting..." : "Restore",
  }[step];

  const close = step === "done" ? reloadEverything : onClose;
  const footer = running ? null : STEPS.includes(step) ? (
    <>
      <button type="button" className="btn btn-outline-secondary" onClick={onClose} disabled={busy}>
        Cancel
      </button>
      <button className={`btn ${step === "confirm" ? "btn-danger" : "btn-primary"}`} disabled={!ready || busy}>
        {label}
      </button>
    </>
  ) : (
    <button type="button" className="btn btn-primary" onClick={close}>
      {step === "done" ? "Reload the app" : "Close"}
    </button>
  );

  const passwordField = (
    <PasswordField
      key={step}
      id={`restore-password-${step}`}
      label="Your password"
      autoComplete="current-password"
      value={password}
      onChange={(e) => setPassword(e.target.value)}
    />
  );

  return (
    <Modal
      title={TITLES[step]}
      onClose={close}
      locked={running || busy}
      closeOnBackdrop={false}
      onSubmit={(e) => {
        e.preventDefault();
        submit?.();
      }}
      footer={footer}
    >
      {STEPS.includes(step) && (
        <div className="flow-progress mb-3" role="img" aria-label={`Step ${STEPS.indexOf(step) + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <span key={s} className={i <= STEPS.indexOf(step) ? "done" : ""} />
          ))}
        </div>
      )}

      {step === "file" && (
        <>
          <label className="form-label" htmlFor="restore-file">
            Backup file
          </label>
          <input
            id="restore-file"
            type="file"
            className="form-control"
            accept=".gz"
            aria-describedby="restore-file-help"
            onChange={(e) => {
              setFile(e.target.files[0] || null);
              setError("");
            }}
          />
          <div className="form-text" id="restore-file-help">
            A file that ends in .jsonl.gz. It is only checked for now: nothing changes yet.
          </div>
        </>
      )}

      {step === "compare" && (
        <>
          <p>
            This backup was made on <strong>{formatDateTime(backup.createdAt)}</strong>.
          </p>
          <table className="table mb-2">
            <thead>
              <tr>
                <th scope="col">Records</th>
                <th scope="col" className="text-end">
                  Now
                </th>
                <th scope="col" className="text-end">
                  Backup
                </th>
              </tr>
            </thead>
            <tbody>
              {backup.tables.map((t) => (
                <tr key={t.name}>
                  <th scope="row" className="fw-normal">
                    {t.label}
                  </th>
                  <td className="text-end">{t.now.toLocaleString()}</td>
                  <td className="text-end">{t.backup.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-muted mb-0">Admin accounts aren't counted: they stay as they are.</p>
        </>
      )}

      {step === "safety" && (
        <>
          <p>If you change your mind after the restore, this file is the only way back. Keep it until you are sure.</p>
          {saved ? (
            <div className="notice notice-success mb-0" role="status">
              <i className="bi bi-check-circle" aria-hidden="true" />
              <div>The backup of now is downloaded. Check that you can find the file before you continue.</div>
            </div>
          ) : (
            passwordField
          )}
        </>
      )}

      {step === "confirm" && (
        <>
          <p>
            All data is replaced with the backup of <strong>{formatDateTime(backup.createdAt)}</strong>. Nobody can change
            anything until it is finished, and members and staff must sign in again.
          </p>
          <div className="mb-3">{passwordField}</div>
          <label className="form-label" htmlFor="restore-confirm">
            Type RESTORE to confirm
          </label>
          <input
            id="restore-confirm"
            className="form-control"
            value={typed}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
          />
        </>
      )}

      {running && (
        <>
          <p role="status">{progressText(status)}</p>
          <progress
            className="w-100"
            aria-label="Restore progress"
            {...(status?.stage === "loading" && status.total ? { value: status.done, max: status.total } : {})}
          />
          <p className="text-muted mt-2 mb-0">Keep this page open. It can't be closed until the restore is finished.</p>
        </>
      )}

      {step === "done" && (
        <div className="notice notice-success mb-0" role="status">
          <i className="bi bi-check-circle" aria-hidden="true" />
          <div>All data is back as it was in the backup. You are still signed in.</div>
        </div>
      )}
      {step === "failed" && (
        <div className="notice notice-danger mb-0" role="alert">
          <i className="bi bi-exclamation-circle" aria-hidden="true" />
          <div>{status.message}</div>
        </div>
      )}

      {error && (
        <div className="field-error mt-2" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
