import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import Modal from "../../components/Modal.jsx";
import PasswordField from "../../components/PasswordField.jsx";
import RestoreDialog from "../../components/RestoreDialog.jsx";
import { downloadBackup } from "../../utils/backup.js";

function DownloadDialog({ onClose }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { tooLarge } = await downloadBackup(password);
      toast.success("Backup downloaded");
      if (tooLarge) {
        toast.warn("This backup is too large to restore on this page. Use the server's restore command.", { autoClose: false });
      }
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Download a backup"
      size="sm"
      onClose={onClose}
      locked={busy}
      onSubmit={submit}
      footer={
        <button className="btn btn-primary" disabled={busy || !password}>
          <i className="bi bi-download me-2" aria-hidden="true" />
          {busy ? "Preparing..." : "Download"}
        </button>
      }
    >
      <PasswordField
        id="backup-password"
        label="Your password"
        autoComplete="current-password"
        data-autofocus=""
        value={password}
        error={error}
        onChange={(e) => setPassword(e.target.value)}
      />
    </Modal>
  );
}

export default function Backup() {
  const [dialog, setDialog] = useState(null); // null | "download" | "restore" | { running: id }

  // A restore goes on when its page is closed: show it again.
  useEffect(() => {
    api
      .get("/backup/status")
      .then(({ data }) => data.data?.state === "running" && setDialog({ running: data.data.id }))
      .catch(() => {});
  }, []);

  return (
    <>
      <h1 className="page-title mb-3">Backup</h1>
      <div className="notice notice-warning">
        <i className="bi bi-shield-lock" aria-hidden="true" />
        <div>
          A backup holds private data: members' names, contact details, payments, password hashes and QR pass keys. Keep
          the file somewhere safe and never share it.
        </div>
      </div>

      <div className="row g-3">
        <div className="col-lg-6">
          <section className="card border-0 shadow-sm h-100">
            <div className="card-body d-flex flex-column align-items-start">
              <h2 className="h4 mb-1">Download</h2>
              <p className="text-muted mb-2">
                Saves members, staff, plans, promotions, subscriptions, payments, check-ins, QR passes and notifications
                in one file.
              </p>
              <p className="text-muted flex-grow-1">
                Not included: admin accounts, the activity log, and the payment photos themselves. The file only has links
                to the photos.
              </p>
              <button type="button" className="btn btn-primary" onClick={() => setDialog("download")}>
                <i className="bi bi-download me-2" aria-hidden="true" />
                Download a backup
              </button>
            </div>
          </section>
        </div>
        <div className="col-lg-6">
          <section className="card border-0 shadow-sm h-100">
            <div className="card-body d-flex flex-column align-items-start">
              <h2 className="h4 mb-1">Restore</h2>
              <p className="text-muted mb-2">
                Replaces all data with a backup. Everything added or changed after that backup is lost.
              </p>
              <p className="text-muted flex-grow-1">
                Members and staff must sign in again. Admin accounts stay as they are. You see what is in the file before
                anything changes.
              </p>
              <button type="button" className="btn btn-outline-danger" onClick={() => setDialog("restore")}>
                <i className="bi bi-arrow-counterclockwise me-2" aria-hidden="true" />
                Restore a backup
              </button>
            </div>
          </section>
        </div>
      </div>

      {dialog === "download" && <DownloadDialog onClose={() => setDialog(null)} />}
      {dialog && dialog !== "download" && <RestoreDialog runningId={dialog.running} onClose={() => setDialog(null)} />}
    </>
  );
}
