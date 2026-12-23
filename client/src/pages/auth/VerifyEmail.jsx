import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import api, { getErrorMessage } from "../../api/axios.js";
import AuthPage from "../../components/AuthPage.jsx";
import Loader from "../../components/Loader.jsx";

const TITLE = { checking: "Confirming your email", done: "Your email is confirmed", failed: "Couldn't confirm your email" };

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const email = params.get("email") || "";
  const complete = Boolean(token && email);
  const [state, setState] = useState(
    complete ? { status: "checking" } : { status: "failed", message: "This link isn't complete. Open it from your email again." }
  );
  const asked = useRef(false);

  useEffect(() => {
    // The link works once, so never send it twice.
    if (!complete || asked.current) return;
    asked.current = true;
    api
      .post("/auth/verify-email", { token, email })
      .then(() => setState({ status: "done" }))
      .catch((e) => setState({ status: "failed", message: getErrorMessage(e) }));
  }, [complete, token, email]);

  return (
    <AuthPage title={TITLE[state.status]}>
      <div role="status">
        {state.status === "checking" && <Loader label="Just a moment..." />}
        {state.status === "done" && (
          <>
            <p>Thanks. Your account is all set.</p>
            <Link to="/login" className="btn btn-primary w-100">
              <i className="bi bi-arrow-right me-2" aria-hidden="true" />
              Continue
            </Link>
          </>
        )}
        {state.status === "failed" && (
          <>
            <p>{state.message}</p>
            <Link to="/login" className="btn btn-outline-secondary w-100">
              <i className="bi bi-arrow-left me-2" aria-hidden="true" />
              Back to sign in
            </Link>
          </>
        )}
      </div>
    </AuthPage>
  );
}
