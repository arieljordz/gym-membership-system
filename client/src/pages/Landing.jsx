import { QRCodeSVG } from "qrcode.react";
import { useSelector } from "react-redux";
import { Link, Navigate } from "react-router-dom";
import api from "../api/axios.js";
import { LoadError } from "../components/EmptyState.jsx";
import InstallAppButton from "../components/InstallAppButton.jsx";
import Loader from "../components/Loader.jsx";
import PlanCard from "../components/PlanCard.jsx";
import useLoad from "../hooks/useLoad.js";
import { homeFor } from "../navigation.js";
import { formatDate } from "../utils/format.js";
import { bestPromo } from "../utils/promos.js";

const STEPS = [
  { title: "Create your account", text: "All you need is an email address." },
  { title: "Choose a plan and pay", text: "Send your payment, then upload the proof. We check it and switch on your pass." },
  { title: "Scan in", text: "Show your QR pass at the front desk. Once you have opened it online, it works without a signal too." },
];

const loadOffers = async () => {
  const [plans, promos] = await Promise.all([api.get("/plans"), api.get("/promos/active")]);
  return { plans: plans.data.data, promos: promos.data.data };
};

function Offers() {
  const { data, loading, reload } = useLoad(loadOffers);
  if (!data) return loading ? <Loader label="Loading plans..." /> : <LoadError what="the plans" onRetry={reload} />;
  if (data.plans.length === 0) return <p className="text-muted mb-0">Ask the front desk about our plans.</p>;

  const offers = data.plans.map((plan) => ({ plan, promo: bestPromo(data.promos, plan._id) }));
  const promos = [...new Map(offers.filter((o) => o.promo).map((o) => [o.promo._id, o.promo])).values()];

  return (
    <>
      {promos.map((p) => (
        <p key={p._id} className="site-promo">
          <strong>{p.discountPercentage}% off</strong> with {p.promoName}, until {formatDate(p.endDate)}. It's applied for you.
        </p>
      ))}
      <div className="plan-grid">
        {offers.map(({ plan, promo }) => (
          <PlanCard
            key={plan._id}
            plan={plan}
            promo={promo}
            heading="h3"
            action={
              <Link to={`/register?plan=${plan._id}`} className="btn btn-primary w-100">
                <i className="bi bi-bag-check me-2" aria-hidden="true" />
                Choose {plan.name}
              </Link>
            }
          />
        ))}
      </div>
    </>
  );
}

export default function Landing() {
  const { user, token, initialized } = useSelector((s) => s.auth);
  if (user) return <Navigate to={homeFor(user.role)} replace />;
  // Signed in, but the account hasn't loaded yet: don't flash the public page.
  if (token && !initialized) return <Loader full />;

  return (
    <>
      <div className="site-hero" data-bs-theme="dark">
        <header className="site-width site-nav">
          <span className="site-brand">
            <span className="brand-badge brand-badge-sm">
              <i className="bi bi-heart-pulse" aria-hidden="true" />
            </span>
            <span className="brand-name">FitZone Gym</span>
          </span>
          <div className="d-flex gap-2">
            <InstallAppButton className="btn btn-outline-light" />
            <Link to="/login" className="btn btn-outline-light">
              <i className="bi bi-box-arrow-in-right me-2" aria-hidden="true" />
              Sign in
            </Link>
          </div>
        </header>
        <div className="site-width site-hero-grid">
          <div>
            <h1 className="site-headline">
              Join online. <br />
              Scan in. <br />
              <span>Train.</span>
            </h1>
            <p className="site-lead">Your membership lives on your phone, from your first payment to every visit.</p>
            <div className="d-flex flex-wrap gap-2">
              <Link to="/register" className="btn btn-primary btn-lg">
                <i className="bi bi-person-plus me-2" aria-hidden="true" />
                Join now
              </Link>
              <a href="#plans" className="btn btn-outline-light btn-lg">
                <i className="bi bi-card-checklist me-2" aria-hidden="true" />
                See plans
              </a>
            </div>
          </div>
          <div className="site-pass" aria-hidden="true">
            <div className="d-flex justify-content-between align-items-start gap-3">
              <div>
                <div className="pass-name">Your name</div>
                <div>Your plan</div>
              </div>
              <span className="pass-status">Active</span>
            </div>
            <div className="pass-code">
              <QRCodeSVG value="FitZone Gym sample pass" level="M" marginSize={2} />
            </div>
          </div>
        </div>
      </div>

      <main>
        <section className="site-width site-section" id="plans" aria-labelledby="plans-title">
          <h2 className="site-title" id="plans-title">
            Plans
          </h2>
          <Offers />
        </section>

        <section className="site-width site-section" aria-labelledby="steps-title">
          <h2 className="site-title" id="steps-title">
            How to join
          </h2>
          <ol className="site-steps">
            {STEPS.map((s) => (
              <li key={s.title}>
                <h3 className="h4 mb-1">{s.title}</h3>
                <p className="text-muted mb-0">{s.text}</p>
              </li>
            ))}
          </ol>
          <Link to="/register" className="btn btn-primary btn-lg mt-4">
            <i className="bi bi-person-plus me-2" aria-hidden="true" />
            Join now
          </Link>
        </section>
      </main>

      <footer className="site-width site-foot">
        <span>FitZone Gym</span>
        <span>
          Already a member? <Link to="/login">Sign in</Link>
        </span>
      </footer>
    </>
  );
}
