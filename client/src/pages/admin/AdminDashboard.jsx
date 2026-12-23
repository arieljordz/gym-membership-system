import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip } from "chart.js";
import { Bar } from "react-chartjs-2";
import { Link } from "react-router-dom";
import api from "../../api/axios.js";
import BusynessCard from "../../components/BusynessCard.jsx";
import { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import StatCard from "../../components/StatCard.jsx";
import useChartColors from "../../hooks/useChartColors.js";
import useLoad from "../../hooks/useLoad.js";
import { peso, plural } from "../../utils/format.js";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

const loadDashboard = async () => {
  const [stats, insights, pending] = await Promise.all([
    api.get("/dashboard/admin"),
    api.get("/dashboard/insights"),
    api.get("/payments?status=pending&limit=1"),
  ]);
  return { ...stats.data.data, insights: insights.data.data, pendingPayments: pending.data.meta.total };
};

function Attention({ pendingPayments, insights }) {
  const items = [
    {
      count: pendingPayments,
      title: `${plural(pendingPayments, "payment")} to review`,
      detail: "Memberships start once you approve.",
      to: "/admin/payments",
      action: "Review",
      icon: "bi-clipboard-check",
    },
    {
      count: insights.expiringUnrenewed,
      title: `${plural(insights.expiringUnrenewed, "membership")} ending within 7 days`,
      detail: "Not renewed yet. They get reminder emails.",
      to: "/admin/subscriptions?show=expiring",
      action: "See who",
      icon: "bi-people",
    },
    {
      count: insights.atRiskCount,
      title: `${plural(insights.atRiskCount, "member")} drifting away`,
      detail: `No visit in ${insights.atRiskDays} days or more.`,
      to: "/admin/insights",
      action: "See who",
      icon: "bi-people",
    },
  ].filter((i) => i.count > 0);

  return (
    <section className="card border-0 shadow-sm mb-3">
      <div className="card-body">
        <h2 className="h4 mb-2">Needs your attention</h2>
        {items.length === 0 ? (
          <p className="mb-0">
            <i className="bi bi-check-circle-fill text-success-emphasis me-2" aria-hidden="true" />
            You're all caught up.
          </p>
        ) : (
          <ul className="row-list">
            {items.map((i) => (
              <li key={i.to} className="align-items-center">
                <div>
                  <div className="fw-semibold">{i.title}</div>
                  <div className="small text-muted">{i.detail}</div>
                </div>
                <Link to={i.to} className="btn btn-sm btn-outline-secondary flex-shrink-0" aria-label={`${i.action}: ${i.title}`}>
                  <i className={`bi ${i.icon} me-1`} aria-hidden="true" />
                  {i.action}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function WeekChart({ title, days, format }) {
  const colors = useChartColors();
  // The server sends local calendar days: read them as local, not UTC.
  const labels = days.map((d) => new Date(`${d.date}T00:00`).toLocaleDateString("en-PH", { weekday: "short" }));
  return (
    <section className="card border-0 shadow-sm h-100">
      <div className="card-body">
        <h2 className="h4 mb-3">{title}</h2>
        <div className="chart-box" style={{ height: 200 }}>
          <Bar
            aria-label={`${title}. ${days.map((d, i) => `${labels[i]} ${format(d.value)}`).join(", ")}`}
            data={{
              labels,
              datasets: [
                {
                  data: days.map((d) => d.value),
                  backgroundColor: days.map((_, i) => (i === days.length - 1 ? colors.brand : colors.muted)),
                  borderRadius: 4,
                },
              ],
            }}
            options={{
              maintainAspectRatio: false,
              plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => format(c.raw) } } },
              scales: {
                y: { beginAtZero: true, ticks: { precision: 0, color: colors.text }, grid: { color: colors.line } },
                x: { ticks: { color: colors.text }, grid: { display: false } },
              },
            }}
          />
        </div>
        <div className="small text-muted mt-2">Last 7 days. Today is orange.</div>
      </div>
    </section>
  );
}

function PlanShare({ plans }) {
  const sorted = [...plans].sort((a, b) => b.count - a.count);
  const total = sorted.reduce((sum, p) => sum + p.count, 0);
  return (
    <section className="card border-0 shadow-sm h-100">
      <div className="card-body">
        <h2 className="h4 mb-3">Active memberships by plan</h2>
        {total === 0 ? (
          <p className="text-muted mb-0">No active memberships yet.</p>
        ) : (
          <ul className="share-list">
            {sorted.map((p) => (
              <li key={p.name}>
                <div className="d-flex justify-content-between gap-3">
                  <span>{p.name}</span>
                  <span className="fw-semibold">{p.count}</span>
                </div>
                <div className="share-bar" aria-hidden="true">
                  <span style={{ width: `${(p.count / total) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default function AdminDashboard() {
  const { data, loading, reload } = useLoad(loadDashboard);
  if (!data) return loading ? <Loader /> : <LoadError what="the dashboard" onRetry={reload} />;
  const { members, revenue, attendance, charts } = data;

  return (
    <>
      <h1 className="page-title mb-3">Dashboard</h1>
      <Attention {...data} />

      <div className="row g-3 mb-3">
        <div className="col-sm-6 col-xl-3">
          <StatCard
            icon="bi-person-check"
            label="Active members"
            value={members.active}
            sub={`${plural(members.total, "account")}, ${members.expired} expired`}
          />
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard
            icon="bi-cash-stack"
            label="Revenue this month"
            value={peso(revenue.monthly)}
            sub={`${peso(revenue.daily)} today`}
          />
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard
            icon="bi-door-open"
            label="Check-ins today"
            value={attendance.today}
            sub={`${attendance.week} in the last 7 days`}
          />
        </div>
        <div className="col-sm-6 col-xl-3">
          <StatCard icon="bi-person-plus" label="New members" value={members.newThisWeek} sub="In the last 7 days" />
        </div>
      </div>

      <div className="row g-3">
        <div className="col-lg-6">
          <WeekChart
            title={`Revenue: ${peso(revenue.weekly)}`}
            days={charts.revenueTrend.map((d) => ({ date: d.date, value: d.total }))}
            format={peso}
          />
        </div>
        <div className="col-lg-6">
          <WeekChart
            title={`Check-ins: ${attendance.week}`}
            days={charts.attendanceTrend.map((d) => ({ date: d.date, value: d.count }))}
            format={(n) => plural(n, "check-in")}
          />
        </div>
        <div className="col-lg-6">
          <BusynessCard title="How busy is it now?" />
        </div>
        <div className="col-lg-6">
          <PlanShare plans={charts.planDistribution} />
        </div>
      </div>
    </>
  );
}
