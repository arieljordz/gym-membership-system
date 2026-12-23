import api from "../../api/axios.js";
import DataList from "../../components/DataList.jsx";
import EmptyState, { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import useLoad from "../../hooks/useLoad.js";
import { formatDate, formatTime, plural } from "../../utils/format.js";
import { SCAN_RESULT } from "../../utils/constants.js";

// The API returns the latest 100 records.
const HISTORY_LIMIT = 100;

function Result({ log }) {
  const r = SCAN_RESULT[log.scanResult] || SCAN_RESULT.not_found;
  return <span className={`badge bg-${r.color}`}>{r.label}</span>;
}

const isThisMonth = (date) => {
  const d = new Date(date);
  const now = new Date();
  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
};

export default function MyAttendance() {
  const { data: logs, loading, reload } = useLoad(async () => (await api.get("/attendance/mine")).data.data);

  if (!logs) return loading ? <Loader /> : <LoadError what="your visits" onRetry={reload} />;

  if (logs.length === 0) {
    return (
      <>
        <h1 className="page-title mb-3">Visits</h1>
        <EmptyState icon="bi-calendar-check" title="No visits yet">
          Scan your QR pass at the entrance and your visits show up here.
        </EmptyState>
      </>
    );
  }

  const visits = logs.filter((a) => a.scanResult === "granted");
  const total = logs.length < HISTORY_LIMIT ? "in total" : `in your last ${HISTORY_LIMIT} records`;

  return (
    <>
      <h1 className="page-title mb-1">Visits</h1>
      <p className="text-muted">
        {plural(visits.filter((a) => isThisMonth(a.date)).length, "visit")} this month, {visits.length} {total}
      </p>
      <DataList
        label="Visits"
        items={logs}
        columns={[
          { label: "Date", cell: (a) => <span className="fw-medium">{formatDate(a.date)}</span> },
          { label: "Time in", cell: (a) => formatTime(a.timeIn) },
          { label: "Time out", cell: (a) => formatTime(a.timeOut) },
          { label: "Result", cell: (a) => <Result log={a} /> },
        ]}
        card={(a) => (
          <div className="d-flex justify-content-between align-items-center gap-2">
            <div>
              <div className="fw-semibold">{formatDate(a.date)}</div>
              {a.timeIn && (
                <div className="text-muted small">
                  In {formatTime(a.timeIn)}
                  {a.timeOut && `, out ${formatTime(a.timeOut)}`}
                </div>
              )}
            </div>
            <Result log={a} />
          </div>
        )}
      />
    </>
  );
}
