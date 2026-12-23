import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { downloadFile } from "../../utils/download.js";
import Loader from "../../components/Loader.jsx";
import { peso, formatDateTime, titleCase } from "../../utils/format.js";
import { STATUS_BADGE } from "../../utils/constants.js";

export default function MyPayments() {
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get("/payments/mine");
        setPayments(res.data.data);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Proof images are served only to their owner, so fetch with auth and open as a blob.
  const viewProof = async (p) => {
    if (p.proofImage?.startsWith("http")) return window.open(p.proofImage, "_blank", "noopener");
    try {
      const { data } = await api.get(`/payments/${p._id}/proof`, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  if (loading) return <Loader />;

  return (
    <div>
      <h1 className="page-title mb-3">My Payment History</h1>
      <div className="card border-0 shadow-sm">
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead className="table-light">
              <tr>
                <th>Date</th>
                <th>Plan</th>
                <th>Amount</th>
                <th>Method</th>
                <th>Reference</th>
                <th>Status</th>
                <th>Documents</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p._id}>
                  <td>{formatDateTime(p.createdAt)}</td>
                  <td>{p.subscription?.plan?.name || "-"}</td>
                  <td>{peso(p.amount)}</td>
                  <td>{titleCase(p.method)}</td>
                  <td>{p.referenceNumber || "-"}</td>
                  <td>
                    <span className={`badge bg-${STATUS_BADGE[p.status] || "secondary"}`}>{titleCase(p.status)}</span>
                  </td>
                  <td className="text-nowrap">
                    {p.proofImage && (
                      <button className="btn btn-sm btn-link p-0 me-3" onClick={() => viewProof(p)}>
                        Proof
                      </button>
                    )}
                    {p.status === "approved" && (
                      <button
                        className="btn btn-sm btn-outline-secondary"
                        onClick={() => downloadFile(`/payments/${p._id}/receipt`, `receipt-${p._id}.pdf`).catch((e) => toast.error(getErrorMessage(e)))}
                      >
                        <i className="bi bi-file-earmark-text me-1" /> Receipt
                      </button>
                    )}
                    {!p.proofImage && p.status !== "approved" && "-"}
                  </td>
                </tr>
              ))}
              {payments.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center text-muted py-4">
                    No payments yet.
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
