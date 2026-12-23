import { Link } from "react-router-dom";
import AuthPage from "../components/AuthPage.jsx";

export default function NotFound() {
  return (
    <AuthPage title="Page not found">
      <p>The link may be old or mistyped.</p>
      <Link to="/" className="btn btn-primary w-100">
        <i className="bi bi-house me-2" aria-hidden="true" />
        Go to the home page
      </Link>
    </AuthPage>
  );
}
