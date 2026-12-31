import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import api from "../../api/axios.js";
import BusynessCard from "../../components/BusynessCard.jsx";
import { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import PendingNotice, { pendingState } from "../../components/PendingNotice.jsx";
import useLoad from "../../hooks/useLoad.js";
import { formatDate, formatTime, daysLeft, plural } from "../../utils/format.js";
import { SCAN_RESULT } from "../../utils/constants.js";

const RENEW_REMINDER_DAYS = 7;
const RECENT_VISITS = 5;

const loadHome = async () => {
  const [membership, attendance, pending] = await Promise.all([
    api.get("/subscriptions/membership"),
    api.get("/attendance/mine"),
    // These two aren't saved for offline use; home still opens without them.
    Promise.all([
      api.get("/subscriptions/mine", { wakeRetry: false }),
      api.get("/payments/mine", { wakeRetry: false }),
    ])
      .then(([subs, pays]) => pendingState(subs.data.data, pays.data.data))
      .catch(() => null),
  ]);
  return { membership: membership.data.data, attendance: attendance.data.data, pending };
};

function MembershipCard({ subscription, coverageEnd, pending }) {
  if (!subscription) {
    return (
      <section className="member-card" aria-label="Membership">
        <div className="member-card-big">No active membership</div>
        <p className="mb-0">
          {pending ? "It starts once your payment is approved." : "Choose a plan to get your QR pass."}
        </p>
        {!pending && (
          <Link to="/plans" className="btn btn-primary btn-lg mt-4">
            <i className="bi bi-card-checklist me-2" aria-hidden="true" />
            See plans
          </Link>
        )}
      </section>
    );
  }

  const frozen = subscription.status === "frozen";
  let detail = `Covered until ${formatDate(coverageEnd)}`;
  if (frozen) {
    detail = subscription.frozenUntil
      ? `Resumes on ${formatDate(subscription.frozenUntil)}`
      : "Ask the front desk when you're ready to resume";
  }
  return (
    <section className="member-card" aria-label="Membership">
      <div className="d-flex justify-content-between align-items-center gap-2">
        <span className="fw-semibold">{subscription.plan?.name}</span>
        <span className={`pass-status ${frozen ? "frozen" : ""}`}>{frozen ? "Frozen" : "Active"}</span>
      </div>
      <div className="member-card-big">{frozen ? "On hold" : `${plural(daysLeft(coverageEnd), "day")} left`}</div>
      <p className="mb-4">{detail}</p>
      <Link to="/membership" className="btn btn-primary btn-lg">
        <i className="bi bi-qr-code me-2" aria-hidden="true" />
        Show QR pass
      </Link>
    </section>
  );
}

export default function MemberDashboard() {
  const user = useSelector((s) => s.auth.user);
  const { data, loading, reload } = useLoad(loadHome);

  if (!data) return loading ? <Loader /> : <LoadError what="your membership" onRetry={reload} />;

  const { membership, attendance, pending } = data;
  const sub = membership.subscription;
  const coverageEnd = membership.coverageEnd || sub?.endDate;
  const days = daysLeft(coverageEnd);
  const renewSoon = sub && sub.status !== "frozen" && days <= RENEW_REMINDER_DAYS && !pending;

  return (
    <>
      <h1 className="page-title mb-3">Hi, {user?.firstName}</h1>
      <div className="home-grid">
        <div>
          {renewSoon && (
            <div className="notice notice-warning">
              <i className="bi bi-alarm" aria-hidden="true" />
              <div className="flex-grow-1">
                Your membership ends in <strong>{plural(days, "day")}</strong>. Renew now and the new plan starts right
                after.
              </div>
              <div className="notice-actions">
                <Link to={`/plans?plan=${sub.plan?._id || ""}`} className="btn btn-sm btn-primary">
                  <i className="bi bi-arrow-repeat me-1" aria-hidden="true" />
                  Renew
                </Link>
              </div>
            </div>
          )}
          <PendingNotice pending={pending}>
            <Link to="/plans" className="btn btn-sm btn-primary">
              <i className={`bi ${pending?.status === "rejected" ? "bi-send" : "bi-credit-card"} me-1`} aria-hidden="true" />
              {pending?.status === "rejected" ? "Send proof" : "Finish payment"}
            </Link>
          </PendingNotice>
          <MembershipCard subscription={sub} coverageEnd={coverageEnd} pending={pending} />
        </div>

        <BusynessCard />

        <section className="card border-0 shadow-sm">
          <div className="card-body">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <h2 className="h4 mb-0">Recent visits</h2>
              {attendance.length > 0 && <Link to="/attendance">See all</Link>}
            </div>
            {attendance.length === 0 ? (
              <p className="text-muted mb-0">Your visits show up here after your first check-in.</p>
            ) : (
              <ul className="row-list">
                {attendance.slice(0, RECENT_VISITS).map((a) => (
                  <li key={a._id}>
                    <span className="fw-medium">{formatDate(a.date)}</span>
                    <span className="text-muted">
                      {a.scanResult === "granted"
                        ? `${formatTime(a.timeIn)}${a.timeOut ? ` to ${formatTime(a.timeOut)}` : ""}`
                        : SCAN_RESULT[a.scanResult]?.label}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
