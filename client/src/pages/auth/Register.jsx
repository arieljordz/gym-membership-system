import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import AuthPage, { FormError } from "../../components/AuthPage.jsx";
import BusyIcon from "../../components/BusyIcon.jsx";
import PasswordField from "../../components/PasswordField.jsx";
import { loginUser, registerUser } from "../../features/auth/authSlice.js";
import { afterSignIn } from "../../navigation.js";
import { dayKey } from "../../utils/format.js";

const initial = {
  firstName: "",
  lastName: "",
  email: "",
  contactNumber: "",
  password: "",
  confirmPassword: "",
  gender: "",
  birthdate: "",
  address: "",
};

export default function Register() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const plan = params.get("plan");
  const user = useSelector((s) => s.auth.user);
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mismatch, setMismatch] = useState(false);

  if (user) return <Navigate to={afterSignIn(user.role, { plan })} replace />;

  const loginUrl = plan ? `/login?plan=${plan}` : "/login";
  const field = (name) => ({
    id: `register-${name}`,
    name,
    value: form[name],
    onChange: (e) => {
      setForm({ ...form, [name]: e.target.value });
      if (name === "password" || name === "confirmPassword") setMismatch(false);
    },
  });

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (form.password !== form.confirmPassword) {
      setMismatch(true);
      document.getElementById("register-confirmPassword").focus();
      return;
    }
    setBusy(true);
    const { confirmPassword, ...rest } = form;
    // Leave out what wasn't filled in.
    const res = await dispatch(registerUser(Object.fromEntries(Object.entries(rest).filter(([, v]) => v))));
    if (registerUser.rejected.match(res)) {
      setError(res.payload || "Couldn't create your account. Please try again.");
      setBusy(false);
      return;
    }
    if (res.payload.data?.emailStatus === "failed") {
      toast.warning("Your account is ready, but we couldn't send the email to confirm your address.");
    } else {
      toast.success("Your account is ready. Please confirm your email with the link we're sending you.");
    }
    const signedIn = await dispatch(loginUser({ email: form.email, password: form.password }));
    if (loginUser.rejected.match(signedIn)) navigate(loginUrl, { state: { email: form.email } });
  };

  return (
    <AuthPage
      title="Join FitZone"
      intro={plan ? "Create your account first, then pay for your plan." : "Create your account, then choose a plan."}
      footer={
        <>
          Already have an account? <Link to={loginUrl}>Sign in</Link>
        </>
      }
    >
      <form onSubmit={submit}>
        <FormError>{error}</FormError>
        <div className="row g-3">
          <div className="col-sm-6">
            <label className="form-label" htmlFor="register-firstName">
              First name
            </label>
            <input {...field("firstName")} className="form-control" required autoComplete="given-name" />
          </div>
          <div className="col-sm-6">
            <label className="form-label" htmlFor="register-lastName">
              Last name
            </label>
            <input {...field("lastName")} className="form-control" required autoComplete="family-name" />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="register-email">
              Email
            </label>
            <input {...field("email")} type="email" placeholder="name@example.com" className="form-control" required autoComplete="email" />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="register-contactNumber">
              Contact number (optional)
            </label>
            <input {...field("contactNumber")} type="tel" className="form-control" autoComplete="tel" />
          </div>
          <div className="col-12">
            <PasswordField
              {...field("password")}
              label="Password"
              help="At least 8 characters, with a letter and a number."
              required
              minLength={8}
              pattern="(?=.*[A-Za-z])(?=.*[0-9]).*"
              title="Use at least one letter and one number"
              autoComplete="new-password"
            />
          </div>
          <div className="col-12">
            <PasswordField
              {...field("confirmPassword")}
              label="Confirm password"
              error={mismatch ? "The passwords don't match." : ""}
              required
              autoComplete="new-password"
            />
          </div>
        </div>

        <details className="mt-3">
          <summary>More about you (optional)</summary>
          <div className="row g-3 mt-0">
            <div className="col-sm-6">
              <label className="form-label" htmlFor="register-gender">
                Gender
              </label>
              <select {...field("gender")} className="form-select">
                <option value="">Prefer not to say</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="col-sm-6">
              <label className="form-label" htmlFor="register-birthdate">
                Birthdate
              </label>
              <input {...field("birthdate")} type="date" max={dayKey()} className="form-control" autoComplete="bday" />
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="register-address">
                Address
              </label>
              <input {...field("address")} className="form-control" autoComplete="street-address" />
            </div>
          </div>
        </details>

        <button className="btn btn-primary btn-lg w-100 mt-4" disabled={busy}>
          <BusyIcon busy={busy} icon="bi-person-plus" />
          {busy ? "Creating your account..." : "Create account"}
        </button>
      </form>
    </AuthPage>
  );
}
