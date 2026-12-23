import { useState } from "react";
import { Link } from "react-router-dom";
import api, { getErrorMessage } from "../../api/axios.js";
import AuthPage, { FormError } from "../../components/AuthPage.jsx";
import BusyIcon from "../../components/BusyIcon.jsx";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/auth/forgot-password", { email });
      setSent(true);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthPage
      title={sent ? "Check your email" : "Reset your password"}
      intro={sent ? "" : "We'll email you a link to set a new one."}
      footer={<Link to="/login">Back to sign in</Link>}
    >
      {sent ? (
        <div role="status">
          <p>
            If <strong className="text-break">{email}</strong> has an account, a link to set a new password is on its way.
          </p>
          <p className="text-muted">Nothing after a few minutes? Check your spam folder.</p>
          <button type="button" className="btn btn-outline-secondary w-100" onClick={() => setSent(false)}>
            <i className="bi bi-arrow-left me-2" aria-hidden="true" />
            Use another email
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="d-grid gap-3">
          <FormError>{error}</FormError>
          <div>
            <label className="form-label" htmlFor="forgot-email">
              Email
            </label>
            <input
              id="forgot-email"
              type="email"
              placeholder="name@example.com"
              className="form-control"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>
          <button className="btn btn-primary btn-lg w-100" disabled={busy}>
            <BusyIcon busy={busy} icon="bi-envelope" />
            {busy ? "Sending..." : "Email me a link"}
          </button>
        </form>
      )}
    </AuthPage>
  );
}
