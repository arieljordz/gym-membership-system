import { useState } from "react";
import { toast } from "react-toastify";
import { getErrorMessage } from "../../api/axios.js";
import { downloadFile } from "../../utils/download.js";
import { dayKey } from "../../utils/format.js";

const REPORTS = [
  { key: "membership", title: "Membership", icon: "bi-people", desc: "New, active, expired and cancelled memberships." },
  { key: "revenue", title: "Revenue", icon: "bi-cash-stack", desc: "Approved payments, with totals for each day." },
  { key: "attendance", title: "Attendance", icon: "bi-calendar-check", desc: "Check-ins and refused scans." },
];

const thisMonth = () => {
  const today = dayKey();
  return { dateFrom: `${today.slice(0, 8)}01`, dateTo: today };
};

export default function Reports() {
  const [range, setRange] = useState(thisMonth);
  const [busy, setBusy] = useState("");
  const wrongOrder = Boolean(range.dateFrom && range.dateTo && range.dateFrom > range.dateTo);

  const run = async (report, format) => {
    setBusy(`${report.key}-${format}`);
    try {
      const params = new URLSearchParams({ format });
      if (range.dateFrom) params.set("dateFrom", range.dateFrom);
      if (range.dateTo) params.set("dateTo", range.dateTo);
      await downloadFile(`/reports/${report.key}?${params}`, `${report.key}-report.${format === "excel" ? "xlsx" : "pdf"}`);
      toast.success(`${report.title} report downloaded`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const button = (report, format, label, icon) => (
    <button
      type="button"
      className="btn btn-outline-secondary flex-fill"
      disabled={Boolean(busy) || wrongOrder}
      onClick={() => run(report, format)}
      aria-label={`${report.title} report, ${label}`}
    >
      <i className={`bi ${icon} me-2`} aria-hidden="true" />
      {busy === `${report.key}-${format}` ? "Preparing..." : label}
    </button>
  );

  return (
    <>
      <h1 className="page-title mb-3">Reports</h1>
      <div className="filters">
        <div>
          <label className="form-label" htmlFor="report-from">
            From
          </label>
          <input
            id="report-from"
            type="date"
            className="form-control"
            value={range.dateFrom}
            max={range.dateTo}
            onChange={(e) => setRange({ ...range, dateFrom: e.target.value })}
          />
        </div>
        <div>
          <label className="form-label" htmlFor="report-to">
            To
          </label>
          <input
            id="report-to"
            type="date"
            className="form-control"
            value={range.dateTo}
            min={range.dateFrom}
            onChange={(e) => setRange({ ...range, dateTo: e.target.value })}
          />
        </div>
      </div>
      {wrongOrder && <p role="alert">The "From" date is after the "To" date.</p>}

      <div className="row g-3">
        {REPORTS.map((r) => (
          <div className="col-md-6 col-xl-4" key={r.key}>
            <section className="card border-0 shadow-sm h-100">
              <div className="card-body d-flex flex-column">
                <h2 className="h4 mb-1">
                  <i className={`bi ${r.icon} me-2`} aria-hidden="true" />
                  {r.title}
                </h2>
                <p className="text-muted flex-grow-1">{r.desc}</p>
                <div className="d-flex gap-2">
                  {button(r, "excel", "Excel", "bi-file-earmark-excel")}
                  {button(r, "pdf", "PDF", "bi-file-earmark-pdf")}
                </div>
              </div>
            </section>
          </div>
        ))}
      </div>
    </>
  );
}
