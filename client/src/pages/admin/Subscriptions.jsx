import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { useConfirm } from "../../components/ConfirmProvider.jsx";
import FilterTabs from "../../components/FilterTabs.jsx";
import PagedList from "../../components/PagedList.jsx";
import useLoad from "../../hooks/useLoad.js";
import usePagedList from "../../hooks/usePagedList.js";
import { STATUS_BADGE } from "../../utils/constants.js";
import { dayKey, formatDate, fullName, peso, titleCase } from "../../utils/format.js";

const MAX_FREEZE_DAYS = 90;
const EXPIRING_MS = 7 * 24 * 60 * 60 * 1000;
const TABS = [
  ["", "All", "bi-list-ul"],
  ["active", "Active", "bi-check-circle"],
  ["expiring", "Ending soon", "bi-clock-history"],
  ["pending", "Unpaid", "bi-hourglass-split"],
  ["frozen", "Frozen", "bi-snow"],
  ["expired", "Expired", "bi-calendar-x"],
  ["cancelled", "Cancelled", "bi-x-circle"],
];
const nameOf = (s) => fullName(s.member) || "Deleted member";
const date = (d) => (d ? formatDate(d) : "-");

// Only the membership currently in effect can be frozen (not a queued renewal).
const canFreeze = (s) => {
  const now = Date.now();
  return s.status === "active" && new Date(s.startDate).getTime() <= now && new Date(s.endDate).getTime() > now;
};

// The server can't filter by end date, so go through every active membership.
// Same rule as its "expiring" count: ends within 7 days with no renewal queued.
const loadExpiring = async () => {
  const get = async (page) => (await api.get(`/subscriptions?status=active&limit=100&page=${page}`)).data;
  const first = await get(1);
  const active = [...first.data];
  for (let page = 2; page <= first.meta.pages; page += 1) active.push(...(await get(page)).data);
  const now = Date.now();
  const end = (s) => new Date(s.endDate).getTime();
  return active
    .filter((s) => end(s) >= now && end(s) <= now + EXPIRING_MS)
    .filter((s) => !active.some((n) => n._id !== s._id && n.member?._id === s.member?._id && new Date(n.startDate).getTime() >= end(s)))
    .sort((a, b) => end(a) - end(b));
};

const Status = ({ sub }) => (
  <>
    <span className={`badge bg-${STATUS_BADGE[sub.status] || "secondary"}`}>
      {sub.status === "pending" ? "Unpaid" : titleCase(sub.status)}
    </span>
    {sub.status === "frozen" && (
      <div className="small text-muted mt-1">
        {sub.frozenUntil ? `Until ${formatDate(sub.frozenUntil)}` : "Until resumed"}
        {sub.freezeReason ? ` · ${sub.freezeReason}` : ""}
      </div>
    )}
  </>
);

function SubscriptionList({ list, expiring }) {
  const confirm = useConfirm();

  const save = async (s, action, body) => {
    try {
      const { data } = await api.patch(`/subscriptions/${s._id}/${action}`, body);
      toast.success(data.message);
      list.reload();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };
  const freeze = async (s) => {
    const answer = await confirm({
      title: `Freeze ${nameOf(s)}'s membership?`,
      message: "Gym entry is paused, and the end date moves back by the time it's frozen.",
      confirmLabel: "Freeze membership",
      confirmIcon: "bi-snow",
      fields: [
        {
          name: "until",
          label: "Resume on (optional)",
          type: "date",
          min: dayKey(new Date(), 1),
          max: dayKey(new Date(), MAX_FREEZE_DAYS),
          help: "Leave blank to freeze until you resume it.",
        },
        { name: "reason", label: "Reason (optional)", maxLength: 200 },
      ],
    });
    if (answer) await save(s, "freeze", { until: answer.until || undefined, reason: answer.reason.trim() || undefined });
  };
  const resume = async (s) => {
    const ok = await confirm({
      title: `Resume ${nameOf(s)}'s membership?`,
      message: "They can enter the gym again right away.",
      confirmLabel: "Resume membership",
      confirmIcon: "bi-play-fill",
    });
    if (ok) await save(s, "unfreeze");
  };

  const action = (s) => {
    if (canFreeze(s)) {
      return (
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => freeze(s)} aria-label={`Freeze ${nameOf(s)}`}>
          <i className="bi bi-snow me-1" aria-hidden="true" /> Freeze
        </button>
      );
    }
    if (s.status === "frozen") {
      return (
        <button type="button" className="btn btn-sm btn-primary" onClick={() => resume(s)} aria-label={`Resume ${nameOf(s)}`}>
          <i className="bi bi-play-fill me-1" aria-hidden="true" /> Resume
        </button>
      );
    }
    return null;
  };

  return (
    <PagedList
      list={list}
      what="the subscriptions"
      label="Subscriptions"
      empty={
        expiring
          ? { icon: "bi-check2-circle", title: "Nothing ending soon", children: "Memberships ending within 7 days show up here, unless they're already renewed." }
          : { icon: "bi-arrow-repeat", title: "No subscriptions here" }
      }
      columns={[
        {
          label: "Member",
          cell: (s) => (
            <>
              <div className="fw-semibold">{nameOf(s)}</div>
              <div className="small text-muted text-break">{s.member?.email}</div>
            </>
          ),
        },
        { label: "Plan", cell: (s) => s.plan?.name || "-" },
        { label: "Price", hideBelow: "xl", cell: (s) => peso(s.finalPrice) },
        { label: "Start", className: "text-nowrap", hideBelow: "xl", cell: (s) => date(s.startDate) },
        { label: "End", className: "text-nowrap", cell: (s) => date(s.endDate) },
        { label: "Status", cell: (s) => <Status sub={s} /> },
        { label: "Actions", className: "text-end text-nowrap", cell: action },
      ]}
      card={(s) => {
        const button = action(s);
        return (
          <>
            <div className="d-flex justify-content-between gap-3">
              <div className="min-w-0">
                <div className="fw-semibold">{nameOf(s)}</div>
                <div className="small text-muted text-break">{s.member?.email}</div>
                <div className="small text-muted">
                  {s.plan?.name || "-"} · {peso(s.finalPrice)}
                </div>
                {s.startDate && (
                  <div className="small text-muted">
                    {date(s.startDate)} to {date(s.endDate)}
                  </div>
                )}
              </div>
              <div className="text-end">
                <Status sub={s} />
              </div>
            </div>
            {button && <div className="card-action">{button}</div>}
          </>
        );
      }}
    />
  );
}

function ByStatus({ status }) {
  return <SubscriptionList list={usePagedList("/subscriptions", { status })} />;
}

function Expiring() {
  const { data, ...state } = useLoad(loadExpiring);
  return <SubscriptionList list={{ ...state, items: data, meta: {} }} expiring />;
}

export default function Subscriptions() {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("show") || "";
  const show = TABS.some(([v]) => v === wanted) ? wanted : "";

  return (
    <>
      <div className="page-head">
        <h1 className="page-title mb-0">Subscriptions</h1>
        <FilterTabs
          label="Subscription status"
          options={TABS}
          value={show}
          onChange={(v) => setParams(v ? { show: v } : {}, { replace: true })}
        />
      </div>
      {show === "expiring" ? <Expiring /> : <ByStatus status={show} />}
    </>
  );
}
