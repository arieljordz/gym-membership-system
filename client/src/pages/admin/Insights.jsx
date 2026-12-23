import api from "../../api/axios.js";
import DataList from "../../components/DataList.jsx";
import EmptyState, { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import StatCard from "../../components/StatCard.jsx";
import useLoad from "../../hooks/useLoad.js";
import { formatDate, fullName, peso, plural } from "../../utils/format.js";

const VERY_LONG_DAYS = 30;

const Away = ({ row }) => (
  <span className={`badge bg-${row.daysSinceVisit >= VERY_LONG_DAYS ? "danger" : "warning"}`}>
    {plural(row.daysSinceVisit, "day")}
  </span>
);

function Contact({ member }) {
  return (
    <div className="d-flex gap-2">
      <a className="btn btn-sm btn-outline-secondary" href={`mailto:${member.email}`} aria-label={`Email ${fullName(member)}`}>
        <i className="bi bi-envelope me-1" aria-hidden="true" /> Email
      </a>
      {member.contactNumber && (
        <a className="btn btn-sm btn-outline-secondary" href={`tel:${member.contactNumber}`} aria-label={`Call ${fullName(member)}`}>
          <i className="bi bi-telephone me-1" aria-hidden="true" /> Call
        </a>
      )}
    </div>
  );
}

// Retention and revenue health: who's drifting away, how well members renew,
// what current memberships are worth, and which promos pay off.
export default function Insights() {
  const { data, loading, reload } = useLoad(async () => (await api.get("/dashboard/insights")).data.data);
  if (!data) return loading ? <Loader /> : <LoadError what="the insights" onRetry={reload} />;

  const { renewal, revenue } = data;
  const change =
    revenue.changePct === null
      ? "Nothing to compare with yet"
      : `${revenue.changePct >= 0 ? "Up" : "Down"} ${Math.abs(revenue.changePct)}% on the 30 days before`;

  return (
    <>
      <h1 className="page-title mb-3">Insights</h1>

      <div className="row g-3 mb-4">
        <div className="col-sm-6 col-xl-3">
          <StatCard
            icon="bi-arrow-repeat"
            label="Renewal rate"
            value={renewal.ratePct === null ? "-" : `${renewal.ratePct}%`}
            sub={`${renewal.renewed} of ${renewal.ended} renewed in 90 days`}
          />
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard
            icon="bi-cash-coin"
            label="Monthly run-rate"
            value={peso(data.monthlyRunRate)}
            sub={`From ${plural(data.activeMembers, "active membership")}`}
          />
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard icon="bi-graph-up" label="Revenue, last 30 days" value={peso(revenue.last30)} sub={change} />
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard icon="bi-alarm" label="Ending within 7 days" value={data.expiringUnrenewed} sub="Not renewed yet" />
        </div>
      </div>

      <section className="mb-4">
        <h2 className="h4 mb-1">Drifting away: {plural(data.atRiskCount, "member")}</h2>
        <p className="text-muted">
          Active members with no visit in {data.atRiskDays} days or more. A friendly message now helps them renew.
        </p>
        {data.atRisk.length === 0 ? (
          <EmptyState icon="bi-emoji-smile" title="Everyone has visited recently" />
        ) : (
          <DataList
            label="Members drifting away"
            items={data.atRisk}
            rowKey={(r) => r.member._id}
            columns={[
              {
                label: "Member",
                cell: (r) => (
                  <>
                    <div className="fw-semibold">{fullName(r.member)}</div>
                    <div className="small text-muted text-break">{r.member.email}</div>
                    {r.member.contactNumber && <div className="small text-muted">{r.member.contactNumber}</div>}
                  </>
                ),
              },
              { label: "Plan", hideBelow: "lg", cell: (r) => r.plan || "-" },
              { label: "Last visit", cell: (r) => (r.lastVisit ? formatDate(r.lastVisit) : "Never") },
              { label: "Away", cell: (r) => <Away row={r} /> },
              { label: "Membership ends", hideBelow: "lg", cell: (r) => formatDate(r.endDate) },
              { label: "Contact", cell: (r) => <Contact member={r.member} /> },
            ]}
            card={(r) => (
              <>
                <div className="d-flex justify-content-between gap-3">
                  <div className="min-w-0">
                    <div className="fw-semibold">{fullName(r.member)}</div>
                    <div className="small text-muted">
                      {r.plan ? `${r.plan}, ends` : "Ends"} {formatDate(r.endDate)}
                    </div>
                    <div className="small text-muted">
                      {r.lastVisit ? `Last visit ${formatDate(r.lastVisit)}` : "Never visited"}
                    </div>
                  </div>
                  <div>
                    <Away row={r} />
                  </div>
                </div>
                <div className="mt-3">
                  <Contact member={r.member} />
                </div>
              </>
            )}
          />
        )}
      </section>

      <section>
        <h2 className="h4 mb-1">Promo results</h2>
        <p className="text-muted">All approved payments so far.</p>
        {data.promoStats.length === 0 ? (
          <EmptyState icon="bi-tags" title="No approved payments yet" />
        ) : (
          <DataList
            label="Promo results"
            items={data.promoStats}
            rowKey={(p) => p.promoName}
            columns={[
              { label: "Promo", cell: (p) => <span className="fw-semibold">{p.promoName}</span> },
              { label: "Sales", className: "text-end", cell: (p) => p.sales },
              { label: "Revenue", className: "text-end", cell: (p) => peso(p.revenue) },
              { label: "Discount given", className: "text-end", cell: (p) => peso(p.discountGiven) },
            ]}
            card={(p) => (
              <>
                <div className="fw-semibold">{p.promoName}</div>
                <dl className="summary mb-0">
                  <div>
                    <dt>Sales</dt>
                    <dd>{p.sales}</dd>
                  </div>
                  <div>
                    <dt>Revenue</dt>
                    <dd>{peso(p.revenue)}</dd>
                  </div>
                  <div>
                    <dt>Discount given</dt>
                    <dd>{peso(p.discountGiven)}</dd>
                  </div>
                </dl>
              </>
            )}
          />
        )}
      </section>
    </>
  );
}
