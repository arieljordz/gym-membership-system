import { useState } from "react";
import FilterTabs from "../../components/FilterTabs.jsx";
import PagedList from "../../components/PagedList.jsx";
import PaymentReview from "../../components/PaymentReview.jsx";
import usePagedList from "../../hooks/usePagedList.js";
import { METHOD_LABEL, STATUS_BADGE } from "../../utils/constants.js";
import { formatDate, fullName, peso, titleCase } from "../../utils/format.js";

const TABS = [
  ["pending", "To review", "bi-hourglass-split"],
  ["approved", "Approved", "bi-check-circle"],
  ["rejected", "Rejected", "bi-x-circle"],
  ["", "All", "bi-list-ul"],
];
const planName = (p) => p.subscription?.plan?.name || "-";
const method = (p) => METHOD_LABEL[p.method] || titleCase(p.method);
const nameOf = (p) => fullName(p.member) || "Deleted member";

const Status = ({ payment }) => (
  <span className={`badge bg-${STATUS_BADGE[payment.status] || "secondary"}`}>{titleCase(payment.status)}</span>
);

export default function AdminPayments() {
  const [status, setStatus] = useState("pending");
  const [open, setOpen] = useState(null);
  const list = usePagedList("/payments", { status });

  // Go straight to the next payment waiting on this page.
  const reviewed = () => {
    const items = list.items || [];
    const rest = items.slice(items.findIndex((p) => p._id === open._id) + 1);
    setOpen(rest.find((p) => p.status === "pending") || null);
    list.reload();
  };

  const action = (p) => (
    <button
      type="button"
      className={`btn btn-sm ${p.status === "pending" ? "btn-primary" : "btn-outline-secondary"}`}
      onClick={() => setOpen(p)}
      aria-label={`${p.status === "pending" ? "Review" : "View"} payment from ${nameOf(p)}`}
    >
      <i className={`bi ${p.status === "pending" ? "bi-clipboard-check" : "bi-eye"} me-1`} aria-hidden="true" />
      {p.status === "pending" ? "Review" : "View"}
    </button>
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-title mb-0">Payments</h1>
        <FilterTabs label="Payment status" options={TABS} value={status} onChange={setStatus} />
      </div>
      <PagedList
        list={list}
        what="the payments"
        label="Payments"
        empty={
          status === "pending"
            ? { icon: "bi-check2-circle", title: "Nothing to review", children: "New payments from members show up here." }
            : { icon: "bi-receipt", title: "No payments here" }
        }
        columns={[
          {
            label: "Member",
            cell: (p) => (
              <>
                <div className="fw-semibold">{nameOf(p)}</div>
                <div className="small text-muted text-break">{p.member?.email}</div>
              </>
            ),
          },
          { label: "Plan", hideBelow: "lg", cell: planName },
          { label: "Amount", cell: (p) => peso(p.amount) },
          { label: "Method", hideBelow: "xl", cell: method },
          { label: "Reference", hideBelow: "xl", cell: (p) => p.referenceNumber || "-" },
          { label: "Submitted", className: "text-nowrap", cell: (p) => formatDate(p.createdAt) },
          { label: "Status", cell: (p) => <Status payment={p} /> },
          { label: "Actions", className: "text-end", cell: action },
        ]}
        card={(p) => (
          <>
            <div className="d-flex justify-content-between gap-3">
              <div className="min-w-0">
                <div className="fw-semibold">{nameOf(p)}</div>
                <div className="small text-muted">
                  {planName(p)} · {method(p)}
                </div>
                <div className="small text-muted">{formatDate(p.createdAt)}</div>
              </div>
              <div className="text-end">
                <div className="fw-semibold mb-1">{peso(p.amount)}</div>
                <Status payment={p} />
              </div>
            </div>
            <div className="card-action">{action(p)}</div>
          </>
        )}
      />
      {open && (
        <PaymentReview payment={open} onClose={() => setOpen(null)} onReviewed={reviewed} onStale={list.reload} />
      )}
    </>
  );
}
