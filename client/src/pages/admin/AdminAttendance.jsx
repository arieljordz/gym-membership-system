import { useState } from "react";
import { toast } from "react-toastify";
import { getErrorMessage } from "../../api/axios.js";
import PagedList from "../../components/PagedList.jsx";
import usePagedList from "../../hooks/usePagedList.js";
import { SCAN_RESULT } from "../../utils/constants.js";
import { downloadFile } from "../../utils/download.js";
import { formatDate, formatTime, fullName } from "../../utils/format.js";

const nameOf = (l) => fullName(l.member) || (l.scanResult === "not_found" ? "Unknown code" : "Deleted member");

const Result = ({ log }) => {
  const result = SCAN_RESULT[log.scanResult] || SCAN_RESULT.not_found;
  return (
    <>
      <span className={`badge bg-${result.color}`}>{result.label}</span>
      {log.method === "manual" && <div className="small text-muted mt-1">Checked in by name</div>}
    </>
  );
};

export default function AdminAttendance() {
  const [filters, setFilters] = useState({ result: "", dateFrom: "", dateTo: "" });
  const [busy, setBusy] = useState("");
  const list = usePagedList("/attendance", filters, 12);
  const set = (name) => (e) => setFilters((f) => ({ ...f, [name]: e.target.value }));
  const filtered = Object.values(filters).some(Boolean);

  const exportAs = async (format) => {
    setBusy(format);
    try {
      const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
      params.set("format", format);
      await downloadFile(`/attendance/export?${params}`, `attendance.${format === "excel" ? "xlsx" : "pdf"}`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <div className="page-head">
        <h1 className="page-title mb-0">Attendance</h1>
        <div className="d-flex gap-2">
          <button type="button" className="btn btn-outline-secondary" onClick={() => exportAs("excel")} disabled={Boolean(busy)}>
            <i className="bi bi-file-earmark-excel me-2" aria-hidden="true" />
            {busy === "excel" ? "Preparing..." : "Excel"}
          </button>
          <button type="button" className="btn btn-outline-secondary" onClick={() => exportAs("pdf")} disabled={Boolean(busy)}>
            <i className="bi bi-file-earmark-pdf me-2" aria-hidden="true" />
            {busy === "pdf" ? "Preparing..." : "PDF"}
          </button>
        </div>
      </div>

      <div className="filters">
        <div className="filters-wide">
          <label className="form-label" htmlFor="log-result">
            Result
          </label>
          <select id="log-result" className="form-select" value={filters.result} onChange={set("result")}>
            <option value="">All</option>
            {Object.entries(SCAN_RESULT).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label" htmlFor="log-from">
            From
          </label>
          <input id="log-from" type="date" className="form-control" value={filters.dateFrom} max={filters.dateTo} onChange={set("dateFrom")} />
        </div>
        <div>
          <label className="form-label" htmlFor="log-to">
            To
          </label>
          <input id="log-to" type="date" className="form-control" value={filters.dateTo} min={filters.dateFrom} onChange={set("dateTo")} />
        </div>
      </div>

      {filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo ? (
        <p role="alert">The "From" date is after the "To" date.</p>
      ) : (
        <PagedList
          list={list}
          what="the attendance log"
          label="Attendance"
          empty={{
            icon: "bi-calendar-check",
            title: filtered ? "Nothing matches these filters" : "No check-ins yet",
          }}
          columns={[
            {
              label: "Member",
              cell: (l) => (
                <>
                  <div className="fw-semibold">{nameOf(l)}</div>
                  <div className="small text-muted text-break">{l.member?.email}</div>
                </>
              ),
            },
            { label: "Date", className: "text-nowrap", cell: (l) => formatDate(l.date) },
            { label: "In", className: "text-nowrap", cell: (l) => formatTime(l.timeIn) },
            { label: "Out", className: "text-nowrap", cell: (l) => formatTime(l.timeOut) },
            { label: "Result", cell: (l) => <Result log={l} /> },
          ]}
          card={(l) => (
            <div className="d-flex justify-content-between gap-3">
              <div className="min-w-0">
                <div className="fw-semibold">{nameOf(l)}</div>
                <div className="small text-muted">{formatDate(l.date)}</div>
                {l.timeIn && (
                  <div className="small text-muted">
                    In {formatTime(l.timeIn)}
                    {l.timeOut && `, out ${formatTime(l.timeOut)}`}
                  </div>
                )}
              </div>
              <div className="text-end">
                <Result log={l} />
              </div>
            </div>
          )}
        />
      )}
    </>
  );
}
