import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import AuthPage, { FormError } from "../../components/AuthPage.jsx";
import PasswordField from "../../components/PasswordField.jsx";
import { loginUser } from "../../features/auth/authSlice.js";
import { afterSignIn } from "../../navigation.js";

export default function Login() {
  const dispatch = useDispatch();
  const location = useLocation();
  const [params] = useSearchParams();
  const plan = params.get("plan");
  const user = useSelector((s) => s.auth.user);
  const [form, setForm] = useState({ email: location.state?.email || "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (user) return <Navigate to={afterSignIn(user.role, { plan, from: location.state?.from })} replace />;

  const onChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await dispatch(loginUser(form));
    if (loginUser.rejected.match(res)) {
      setError(res.payload || "Couldn't sign you in. Please try again.");
      setBusy(false);
    }
  };

  return (
    <AuthPage
      title="Welcome back"
      footer={
        <>
          New here? <Link to={plan ? `/register?plan=${plan}` : "/register"}>Create an account</Link>
        </>
      }
    >
      <form onSubmit={submit} className="d-grid gap-3">
        <FormError>{error}</FormError>
        <div>
          <label className="form-label" htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            name="email"
            className="form-control"
            value={form.email}
            onChange={onChange}
            required
            autoComplete="username"
          />
        </div>
        <PasswordField
          id="login-password"
          label="Password"
          name="password"
          value={form.password}
          onChange={onChange}
          required
          autoComplete="current-password"
        />
        <button className="btn btn-primary btn-lg w-100" disabled={busy}>
          {busy ? "Signing in..." : "Sign in"}
        </button>
        <Link to="/forgot-password" className="text-center auth-link">
          Forgot your password?
        </Link>
      </form>
    </AuthPage>
  );
}
