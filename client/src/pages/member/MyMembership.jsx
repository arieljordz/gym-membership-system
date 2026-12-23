import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import api from "../../api/axios.js";
import EmptyState, { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import QRCard from "../../components/QRCard.jsx";
import useLoad from "../../hooks/useLoad.js";
import { peso, formatDate } from "../../utils/format.js";

export default function MyMembership() {
  const user = useSelector((s) => s.auth.user);
  const { data, loading, reload } = useLoad(async () => (await api.get("/subscriptions/membership")).data.data);

  if (!data) return loading ? <Loader /> : <LoadError what="your pass" onRetry={reload} />;

  const sub = data.subscription;
  if (!sub) {
    return (
      <>
        <h1 className="page-title mb-3">QR Pass</h1>
        <EmptyState
          icon="bi-qr-code"
          title="No active membership"
          action={
            <Link to="/plans" className="btn btn-primary">
              <i className="bi bi-card-checklist me-2" aria-hidden="true" />
              See plans
            </Link>
          }
        >
          Your QR pass appears here once your membership is active.
        </EmptyState>
      </>
    );
  }

  const next = data.upcoming?.[0];
  return (
    <>
      {/* On phones the pass itself fills the screen, so the title is for screen readers only. */}
      <h1 className="page-title pass-page-title">QR Pass</h1>
      <div className="pass-layout">
        <QRCard qrPass={data.qrPass} subscription={sub} user={user} serverTime={data.serverTime} />

        <div>
          {sub.status === "frozen" && (
            <div className="notice notice-info">
              <i className="bi bi-snow" aria-hidden="true" />
              <div>
                Your membership is <strong>frozen</strong>
                {sub.frozenUntil && ` until ${formatDate(sub.frozenUntil)}`}, so you can't enter the gym for now. Your end
                date moves back by the time it's frozen.
              </div>
            </div>
          )}
          {next && (
            <div className="notice notice-success">
              <i className="bi bi-calendar-check" aria-hidden="true" />
              <div>
                Renewal confirmed. <strong>{next.plan?.name}</strong> starts on {formatDate(next.startDate)}, and you're
                covered until <strong>{formatDate(data.coverageEnd)}</strong>.
              </div>
            </div>
          )}
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <h2 className="h4 mb-3">Membership details</h2>
              <dl className="summary mb-3">
                <div>
                  <dt>Plan</dt>
                  <dd>{sub.plan?.name}</dd>
                </div>
                <div>
                  <dt>Amount paid</dt>
                  <dd>{peso(sub.finalPrice)}</dd>
                </div>
                <div>
                  <dt>Started</dt>
                  <dd>{formatDate(sub.startDate)}</dd>
                </div>
                <div>
                  <dt>Ends</dt>
                  <dd>{formatDate(sub.endDate)}</dd>
                </div>
              </dl>
              <Link to={`/plans?plan=${sub.plan?._id || ""}`} className="btn btn-outline-secondary w-100">
                <i className="bi bi-arrow-repeat me-2" aria-hidden="true" />
                Renew membership
              </Link>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
