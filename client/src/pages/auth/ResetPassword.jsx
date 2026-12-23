import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import AuthPage, { FormError } from "../../components/AuthPage.jsx";
import BusyIcon from "../../components/BusyIcon.jsx";
import PasswordField from "../../components/PasswordField.jsx";

// Also where members registered at the front desk set their first password.
export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token") || "";
  const email = params.get("email") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setMismatch(true);
      document.getElementById("reset-confirm").focus();
      return;
    }
    setBusy(true);
    try {
      await api.post("/auth/reset-password", { token, email, password });
      toast.success("Your new password is set. You can sign in now.");
      navigate("/login", { state: { email } });
    } catch (err) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  };

  const footer = <Link to="/login">Back to sign in</Link>;
  if (!token || !email) {
    return (
      <AuthPage title="This link isn't complete" footer={footer}>
        <p>Open the link from your email again, or ask for a new one.</p>
        <Link to="/forgot-password" className="btn btn-primary w-100">
          <i className="bi bi-envelope me-2" aria-hidden="true" />
          Get a new link
        </Link>
      </AuthPage>
    );
  }

  return (
    <AuthPage title="Set your password" intro={`For ${email}`} footer={footer}>
      <form onSubmit={submit} className="d-grid gap-3">
        <FormError>
          {error && (
            <>
              {error} <Link to="/forgot-password">Get a new link</Link>
            </>
          )}
        </FormError>
        {/* Tells password managers which account this is. */}
        <input type="email" value={email} autoComplete="username" readOnly hidden />
        <PasswordField
          id="reset-password"
          label="New password"
          help="At least 8 characters, with a letter and a number."
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setMismatch(false);
          }}
          required
          minLength={8}
          pattern="(?=.*[A-Za-z])(?=.*[0-9]).*"
          title="Use at least one letter and one number"
          autoComplete="new-password"
        />
        <PasswordField
          id="reset-confirm"
          label="Confirm new password"
          error={mismatch ? "The passwords don't match." : ""}
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            setMismatch(false);
          }}
          required
          autoComplete="new-password"
        />
        <button className="btn btn-primary btn-lg w-100" disabled={busy}>
          <BusyIcon busy={busy} icon="bi-check-lg" />
          {busy ? "Saving..." : "Save password"}
        </button>
      </form>
    </AuthPage>
  );
}
