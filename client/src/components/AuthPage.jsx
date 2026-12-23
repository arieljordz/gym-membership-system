import { Link } from "react-router-dom";
import WeightPlate from "./WeightPlate.jsx";

/** Frame for the signed-out pages: brand and title on dark, content in a card. */
export default function AuthPage({ title, intro, footer, children }) {
  return (
    <main className="auth">
      <header className="auth-head" data-bs-theme="dark">
        <WeightPlate />
        <Link to="/" className="site-brand">
          <span className="brand-badge brand-badge-sm">
            <i className="bi bi-heart-pulse" aria-hidden="true" />
          </span>
          <span className="brand-name">FitZone Gym</span>
        </Link>
        <div>
          <h1 className="auth-title">{title}</h1>
          {intro && <p className="auth-intro">{intro}</p>}
        </div>
      </header>
      <div className="auth-body">
        <div className="card shadow-sm auth-card">
          <div className="card-body">{children}</div>
        </div>
        {footer && <p className="auth-foot">{footer}</p>}
      </div>
    </main>
  );
}

export function FormError({ children }) {
  return (
    <div role="alert">
      {children && (
        <div className="notice notice-danger">
          <i className="bi bi-exclamation-circle" aria-hidden="true" />
          <div>{children}</div>
        </div>
      )}
    </div>
  );
}
