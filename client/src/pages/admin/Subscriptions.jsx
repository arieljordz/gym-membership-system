import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { useConfirm } from "../../components/ConfirmProvider.jsx";
import Loader from "../../components/Loader.jsx";
import Pagination from "../../components/Pagination.jsx";
import { peso, formatDate, titleCase } from "../../utils/format.js";
import { STATUS_BADGE } from "../../utils/constants.js";

const MAX_FREEZE_DAYS = 90;
// YYYY-MM-DD in local time, for date inputs.
const dayFromNow = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function Subscriptions() {
  const confirm = useConfirm();
  const [loading, setLoading] = useState(true);
  const [subs, setSubs] = useState([]);
  const [meta, setMeta] = useState({ page: 1, pages: 1 });
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, limit: 10 });
      if (status) params.set("status", status);
      const { data } = await api.get(`/subscriptions?${params.toString()}`);
      setSubs(data.data);
      setMeta(data.meta);
    } finally {
      setLoading(false);
    }
  };

  const freeze = async (s) => {
    const answer = await confirm({
      title: `Freeze ${s.member?.firstName || "this member"}'s membership?`,
      message: "Gym entry is paused, and the end date moves back by the time it's frozen.",
      confirmLabel: "Freeze membership",
      fields: [
        {
          name: "until",
          label: "Resume on (optional)",
          type: "date",
          min: dayFromNow(1),
          max: dayFromNow(MAX_FREEZE_DAYS),
          help: "Leave blank to freeze until you resume it.",
        },
        { name: "reason", label: "Reason (optional)", maxLength: 200 },
      ],
    });
    if (!answer) return;
    try {
      await api.patch(`/subscriptions/${s._id}/freeze`, {
        until: answer.until || undefined,
        reason: answer.reason.trim() || undefined,
      });
      toast.success("Membership frozen");
      load();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const unfreeze = async (s) => {
    const ok = await confirm({
      title: `Resume ${s.member?.firstName || "this member"}'s membership?`,
      message: "They can enter the gym again right away.",
      confirmLabel: "Resume membership",
    });
    if (!ok) return;
    try {
      const { data } = await api.patch(`/subscriptions/${s._id}/unfreeze`);
      toast.success(data.message);
      load();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  // Only the membership currently in effect can be frozen (not a queued renewal).
  const canFreeze = (s) => {
    const now = Date.now();
    return s.status === "active" && new Date(s.startDate).getTime() <= now && new Date(s.endDate).getTime() > now;
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status]);

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
        <h1 className="page-title mb-0">Subscriptions</h1>
        <div className="btn-group filter-tabs">
          {["", "pending", "active", "frozen", "expired", "cancelled"].map((s) => (
            <button key={s || "all"} className={`btn btn-sm ${status === s ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => { setPage(1); setStatus(s); }}>
              {s ? titleCase(s) : "All"}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <Loader />
      ) : (
        <div className="card border-0 shadow-sm">
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>Member</th>
                  <th>Plan</th>
                  <th>Price</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {subs.map((s) => (
                  <tr key={s._id}>
                    <td className="fw-semibold">
                      {s.member?.firstName} {s.member?.lastName}
                      <div className="small text-muted">{s.member?.email}</div>
                    </td>
                    <td>{s.plan?.name || "-"}</td>
                    <td>{peso(s.finalPrice)}</td>
                    <td className="small">{s.startDate ? formatDate(s.startDate) : "-"}</td>
                    <td className="small">{s.endDate ? formatDate(s.endDate) : "-"}</td>
                    <td>
                      <span className={`badge bg-${STATUS_BADGE[s.status] || "secondary"}`}>{s.status}</span>
                      {s.status === "frozen" && (
                        <div className="small text-muted">
                          {s.frozenUntil ? `until ${formatDate(s.frozenUntil)}` : "until resumed"}
                          {s.freezeReason ? ` · ${s.freezeReason}` : ""}
                        </div>
                      )}
                    </td>
                    <td className="text-end text-nowrap">
                      {canFreeze(s) && (
                        <button className="btn btn-sm btn-outline-info" onClick={() => freeze(s)}>
                          <i className="bi bi-snow me-1" /> Freeze
                        </button>
                      )}
                      {s.status === "frozen" && (
                        <button className="btn btn-sm btn-info" onClick={() => unfreeze(s)}>
                          <i className="bi bi-play-fill me-1" /> Resume
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {subs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center text-muted py-4">
                      No subscriptions found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Pagination page={meta.page} pages={meta.pages} onChange={setPage} />
    </div>
  );
}
