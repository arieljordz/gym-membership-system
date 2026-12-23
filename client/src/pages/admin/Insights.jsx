import { useEffect, useState } from "react";
import api from "../../api/axios.js";
import Loader from "../../components/Loader.jsx";
import StatCard from "../../components/StatCard.jsx";
import { peso, formatDate } from "../../utils/format.js";

// Retention and revenue health: who's drifting away, how well members renew,
// what current memberships are worth, and which promos pay off.
export default function Insights() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  useEffect(() => {
    api
      .get("/dashboard/insights")
      .then(({ data: r }) => setData(r.data))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Loader />;
  if (!data) return <p className="text-muted">Couldn't load insights.</p>;

  const change = data.revenue.changePct;

  return (
    <div>
      <h1 className="page-title mb-1">Insights</h1>
      <p className="text-muted">Retention and revenue health.</p>

      <div className="row g-3 mb-4">
        <div className="col-sm-6 col-xl-3">
          <StatCard
            icon="bi-arrow-repeat"
            label="Renewal rate (90 days)"
            value={data.renewal.ratePct === null ? "-" : `${data.renewal.ratePct}%`}
            color="success"
          />
          <div className="small text-muted mt-1 px-1">
            {data.renewal.renewed} of {data.renewal.ended} ended memberships renewed within 7 days
          </div>
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard icon="bi-cash-coin" label="Monthly run-rate" value={peso(data.monthlyRunRate)} color="warning" />
          <div className="small text-muted mt-1 px-1">
            Current memberships' value per 30 days ({data.activeMembers} active)
          </div>
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard icon="bi-graph-up" label="Revenue (30 days)" value={peso(data.revenue.last30)} color="primary" />
          <div className={`small mt-1 px-1 ${change === null ? "text-muted" : change >= 0 ? "text-success" : "text-danger"}`}>
            {change === null ? "No data for the previous 30 days" : `${change >= 0 ? "+" : ""}${change}% vs previous 30 days`}
          </div>
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard icon="bi-alarm" label="Expiring in 7 days" value={data.expiringUnrenewed} color="danger" />
          <div className="small text-muted mt-1 px-1">Not renewed yet; they get reminder emails</div>
        </div>
      </div>

      <div className="card border-0 shadow-sm mb-4">
        <div className="card-header bg-transparent fw-semibold d-flex justify-content-between">
          <span>
            Members at risk <span className="badge bg-danger ms-1">{data.atRiskCount}</span>
          </span>
          <span className="small text-muted fw-normal">
            Active membership, no visit in {data.atRiskDays}+ days. A friendly message now helps them renew.
          </span>
        </div>
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead className="table-light">
              <tr>
                <th>Member</th>
                <th>Contact</th>
                <th>Plan</th>
                <th>Last visit</th>
                <th>Days away</th>
                <th>Membership ends</th>
              </tr>
            </thead>
            <tbody>
              {data.atRisk.map((r) => (
                <tr key={r.member._id}>
                  <td className="fw-semibold">
                    {r.member.firstName} {r.member.lastName}
                  </td>
                  <td className="small">
                    <a href={`mailto:${r.member.email}`}>{r.member.email}</a>
                    {r.member.contactNumber && <div className="text-muted">{r.member.contactNumber}</div>}
                  </td>
                  <td>{r.plan || "-"}</td>
                  <td className="small">{r.lastVisit ? formatDate(r.lastVisit) : <span className="text-muted">Never</span>}</td>
                  <td>
                    <span className={`badge bg-${r.daysSinceVisit >= 30 ? "danger" : "warning text-dark"}`}>{r.daysSinceVisit}</span>
                  </td>
                  <td className="small">{formatDate(r.endDate)}</td>
                </tr>
              ))}
              {data.atRisk.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center text-muted py-4">
                    Everyone with an active membership has visited recently.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-header bg-transparent fw-semibold">Promo performance (all approved payments)</div>
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead className="table-light">
              <tr>
                <th>Promo</th>
                <th className="text-end">Sales</th>
                <th className="text-end">Revenue</th>
                <th className="text-end">Discount given</th>
              </tr>
            </thead>
            <tbody>
              {data.promoStats.map((p) => (
                <tr key={p.promoName}>
                  <td>{p.promoName}</td>
                  <td className="text-end">{p.sales}</td>
                  <td className="text-end">{peso(p.revenue)}</td>
                  <td className="text-end">{peso(p.discountGiven)}</td>
                </tr>
              ))}
              {data.promoStats.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center text-muted py-4">
                    No approved payments yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
