import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import api from "../../api/axios.js";
import Loader from "../../components/Loader.jsx";
import QRCard from "../../components/QRCard.jsx";
import { peso, formatDate } from "../../utils/format.js";
import { STATUS_BADGE } from "../../utils/constants.js";

export default function MyMembership() {
  const user = useSelector((s) => s.auth.user);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ subscription: null, qrPass: null, upcoming: [], coverageEnd: null });

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get("/subscriptions/membership");
        setData(res.data.data);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <Loader />;
  const sub = data.subscription;

  if (!sub) {
    return (
      <div className="card border-0 shadow-sm">
        <div className="card-body text-center py-5">
          <i className="bi bi-qr-code display-4 text-muted" />
          <h5 className="mt-3">No Active Membership</h5>
          <p className="text-muted">Subscribe to a plan to receive your QR membership pass.</p>
          <Link to="/plans" className="btn btn-primary">
            Browse Plans
          </Link>
        </div>
      </div>
    );
  }

  const upcoming = data.upcoming || [];
  const frozen = sub.status === "frozen";

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
        <h1 className="page-title mb-0">My QR Membership Pass</h1>
        <Link to={`/plans?plan=${sub.plan?._id || ""}`} className="btn btn-primary btn-sm">
          <i className="bi bi-arrow-repeat me-1" /> Renew
        </Link>
      </div>

      {frozen && (
        <div className="alert alert-info">
          <i className="bi bi-snow me-2" />
          Your membership is <strong>frozen</strong>
          {sub.frozenUntil ? <> until <strong>{formatDate(sub.frozenUntil)}</strong></> : null}. Gym entry is paused,
          and your end date will be pushed back by the time it's frozen.
        </div>
      )}

      {upcoming.length > 0 && (
        <div className="alert alert-success">
          <i className="bi bi-calendar-check me-2" />
          Renewal confirmed: <strong>{upcoming[0].plan?.name}</strong> starts on{" "}
          <strong>{formatDate(upcoming[0].startDate)}</strong>. You're covered until{" "}
          <strong>{formatDate(data.coverageEnd)}</strong>.
        </div>
      )}
      <div className="row g-4">
        <div className="col-md-6 col-lg-5">
          <QRCard qrPass={data.qrPass} subscription={sub} user={user} serverTime={data.serverTime} />
        </div>
        <div className="col-md-6 col-lg-7">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-transparent fw-semibold">Subscription Details</div>
            <ul className="list-group list-group-flush">
              <li className="list-group-item d-flex justify-content-between">
                <span className="text-muted">Plan</span>
                <strong>{sub.plan?.name}</strong>
              </li>
              <li className="list-group-item d-flex justify-content-between">
                <span className="text-muted">Amount Paid</span>
                <strong>{peso(sub.finalPrice)}</strong>
              </li>
              <li className="list-group-item d-flex justify-content-between">
                <span className="text-muted">Start Date</span>
                <span>{formatDate(sub.startDate)}</span>
              </li>
              <li className="list-group-item d-flex justify-content-between">
                <span className="text-muted">End Date</span>
                <span>{formatDate(sub.endDate)}</span>
              </li>
              <li className="list-group-item d-flex justify-content-between">
                <span className="text-muted">Status</span>
                <span className={`badge text-uppercase bg-${STATUS_BADGE[sub.status] || "secondary"}`}>{sub.status}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
